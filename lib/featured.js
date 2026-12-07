// lib/featured.js - Play's FEATURED row (Derik, 7 Dec 2026): the pink "★ GAME" chips under the PLAY
// title, above The Daily. ONE CONFIG: each entry is a game key, its lobby flag, its href, a loader
// (the reader's state, DB) and a status function (PURE, state -> one line). A chip shows only while
// its LOBBY flag is on - the flag that LISTS a game, never the one that merely opens its pages - so a
// game on for testers is never advertised here. Signed out, a chip shows its pre-pick line.
//
// ADDING A GAME (NFL Run, the March bracket) IS A CONFIG ENTRY: key, name, flag, href, load, status.
//
// A loader that throws or finds nothing hides its chip (fail closed); the row never breaks Play.

import { bracketCfpLobbyOn } from './bracketGame/flag.js';
import { footballLobbyOn } from './run/footballScreens.js';
import { dateLabel, timeLabel } from './time/display.js';
import { ordinal } from './leagues/standings.js';

/** "Fri Dec 18" in the reader's zone. */
export const dayOf = (iso, tz = null) => dateLabel(iso, { tz });
/** "Fri Dec 18 5 PM" - the day and the hour, ":00" dropped, no zone (Play names its zone once). */
export function dayTimeOf(iso, tz = null) {
  const t = timeLabel(iso, { tz, zone: false }).replace(':00 ', ' ');
  return `${dayOf(iso, tz)} ${t}`;
}
/** "3rd of 41", or null without a rank. */
export const placeOf = (rank, of) => (rank == null ? null : of ? `${ordinal(rank)} of ${of}` : ordinal(rank));

/** The CFP season a date falls in: a January final belongs to the season before. */
export const cfpSeasonOf = (now = new Date()) => {
  const d = new Date(now);
  return d.getUTCMonth() < 6 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
};

// ---- THE BRACKET · CFP ------------------------------------------------------------------------

/**
 * PURE. state: { locksAt, total, made, complete, points, rank, of, signedIn }.
 *   before the lock, incomplete (or signed out)  "Pick 11 games · locks Fri Dec 18 5 PM"
 *   before the lock, complete                     "Bracket in · locks Fri Dec 18"
 *   after the lock, with an entry                 "<pts> pts · <rank>"
 *   after the lock, no entry                      "Locked · see the board"
 */
export function bracketStatus(s, { now = new Date(), tz = null } = {}) {
  const locked = s.locksAt != null && new Date(now) >= new Date(s.locksAt);
  if (locked) {
    if (!s.signedIn || s.made == null || s.made === 0) return 'Locked · see the board';
    const place = placeOf(s.rank, s.of);
    return `${s.points ?? 0} pts${place ? ` · ${place}` : ''}`;
  }
  if (s.signedIn && s.complete) return `Bracket in · locks ${dayOf(s.locksAt, tz)}`;
  return `Pick ${s.total ?? 11} games · locks ${dayTimeOf(s.locksAt, tz)}`;
}

async function loadBracket(uid, { now }) {
  const { bracketContest, myEntry } = await import('./bracketGame/contest.js');
  const contest = await bracketContest('cfb', cfpSeasonOf(now));
  if (!contest || !contest.locksAt) return null;
  const total = contest.shape.slots.length;
  const base = { locksAt: contest.locksAt, total, made: 0, complete: false, points: null, rank: null, of: null, signedIn: uid != null };
  if (uid == null) return base;
  const e = await myEntry(uid, contest);
  if (!e) return base;
  const { sql } = await import('./db.js');
  const [r] = await sql`SELECT score, ranks FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(uid)}`;
  return {
    ...base, made: e.made, complete: e.complete,
    points: r?.score == null ? 0 : Number(r.score), rank: r?.ranks?.rank ?? null, of: r?.ranks?.of ?? null,
  };
}

// ---- THE RUN · CFP ----------------------------------------------------------------------------

/**
 * PURE. state: { round, locksAt, live, settled, set, rank, of, signedIn }.
 *   open, lineup not full (or signed out)  "Pick your six · Rd 1 Fri Dec 18"
 *   open, all six slots filled             "Your six is set"
 *   live (locked, not settled)             "Rd N live · <rank>"  (no rank: "Rd N live")
 *   settled, next round not open yet       "Rd N final · next round soon"
 */
export function runStatus(s, { tz = null } = {}) {
  const rd = `Rd ${s.round ?? 1}`;
  if (s.settled) return `${rd} final · next round soon`;
  if (s.live) {
    const place = s.signedIn ? placeOf(s.rank, s.of) : null;
    return `${rd} live${place ? ` · ${place}` : ''}`;
  }
  if (s.signedIn && s.set) return 'Your six is set';
  return `Pick your six · ${rd}${s.locksAt ? ` ${dayOf(s.locksAt, tz)}` : ''}`;
}

async function loadRun(uid, { now }) {
  const [{ cfpContext, cfpLive }, { FOOTBALL_SLOTS }, { firstKickoffFor, BRACKET_LOCK }, { sql }] = await Promise.all([
    import('./run/cfp.js'), import('./run/football.js'), import('./bracketGame/contest.js'), import('./db.js'),
  ]);
  const { contest } = await cfpContext(uid, { now });
  const signedIn = uid != null;
  if (!contest) {
    // Rd 1 not opened yet: its date is the CFP's first kickoff (the announced one until CFBD lists it).
    const season = cfpSeasonOf(now);
    const locksAt = (await firstKickoffFor(season).catch((e) => { console.error('[featured] run first kickoff', e?.message); return null; })) ?? BRACKET_LOCK[season] ?? null;
    return locksAt ? { round: 1, locksAt, live: false, settled: false, set: false, rank: null, of: null, signedIn } : null;
  }
  const round = Number(contest.week ?? contest.meta?.roundIndex) || 1;
  const locksAt = contest.locks_at ? new Date(contest.locks_at).toISOString() : null;
  const settled = contest.settled === true;
  const live = !settled && locksAt != null && new Date(now) >= new Date(locksAt);
  const out = { round, locksAt, live, settled, set: false, rank: null, of: null, signedIn };
  if (!signedIn) return out;
  if (live) {
    const { rows } = await cfpLive(contest, { viewerId: uid, now });
    const me = rows.find((r) => r.you);
    return { ...out, rank: me?.rank ?? null, of: me ? rows.length : null };
  }
  const [e] = await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(uid)}`;
  const lineup = e?.lineup ?? {};
  return { ...out, set: FOOTBALL_SLOTS.every((k) => lineup?.[k] != null) };
}

// ---- THE CONFIG -------------------------------------------------------------------------------

export const FEATURED = Object.freeze([
  Object.freeze({ key: 'bracket-cfp', name: 'THE BRACKET · CFP', href: '/bracket/cfp', flag: 'BRACKET_CFP_LOBBY',
    on: (env) => bracketCfpLobbyOn(env), load: loadBracket, status: bracketStatus }),
  // RUN_CFP_LOBBY lists The Run only while RUN_CFP opens it (footballLobbyOn): never a chip to a closed page.
  Object.freeze({ key: 'run-cfp', name: 'THE RUN · CFP', href: '/run/cfp', flag: 'RUN_CFP_LOBBY',
    on: (env) => footballLobbyOn('cfb', env), load: loadRun, status: runStatus }),
]);

/**
 * The chips for this reader: [{ key, name, href, status }], in config order. Flag off -> not loaded at
 * all. A loader that throws or returns null hides only its own chip.
 */
export async function featuredFor(uid = null, { now = new Date(), tz = null, env = process.env, entries = FEATURED, onError = null } = {}) {
  const on = entries.filter((e) => e.on(env));
  const out = await Promise.all(on.map(async (e) => {
    try {
      const state = await e.load(uid == null ? null : Number(uid), { now, tz, env });
      if (state == null) return null;
      return { key: e.key, name: e.name, href: e.href, status: e.status(state, { now, tz }) };
    } catch (err) {
      onError?.(`featured:${e.key}`, err);
      return null;
    }
  }));
  return out.filter(Boolean);
}
