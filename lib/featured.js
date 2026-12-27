// lib/featured.js - Play's FEATURED section (mock B, locked by Derik 8 Dec 2026; mock
// docs/design/mocks/featured-b.dc.html): a pink header ("COLLEGE FOOTBALL PLAYOFF" · "Free · N games")
// above The Daily, then ONE CARD per featured game - a pink name bar (icon + name), one plain sentence,
// a date line and a button; the whole card is the link. ONE CONFIG: the section label, and per game
// its key, name, icon, href, visibility, a loader (the reader's state, DB) and a card function (PURE,
// state -> { sentence, date, button, href }). Signed out, a card shows its pre-pick state.
//
// VISIBILITY. The bracket card follows BRACKET_CFP_LOBBY. The fantasy card shows as PREVIEW whenever
// RUN_CFP opens the pages (no lobby flag needed for a preview); RUN_CFP_LOBBY switches it to PICK once
// Rd 1 is open.
//
// ADDING A GAME (NFL Run, the March bracket) IS A CONFIG ENTRY.
// A loader that throws or finds nothing hides its card (fail closed); the section never breaks Play.

import { bracketCfpLobbyOn } from './bracketGame/flag.js';
import { footballFlagOn, footballLobbyOn } from './run/footballScreens.js';
import { contestLockLabel, contestLockDay } from './time/contestLock.js';
import { ordinal } from './leagues/standings.js';

// THE LOCK LINE IS NOT IN THE READER'S ZONE: lib/time/contestLock.js states every contest lock the same
// for everyone, "Fri Dec 18 · 5:00 PM PT" (a first visit with no sv_tz cookie read 8 PM - 7 Dec 2026).
/** "3rd of 41", or null without a rank. */
export const placeOf = (rank, of) => (rank == null ? null : of ? `${ordinal(rank)} of ${of}` : ordinal(rank));

/** The CFP season a date falls in: a January final belongs to the season before. */
export const cfpSeasonOf = (now = new Date()) => {
  const d = new Date(now);
  return d.getUTCMonth() < 6 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
};

// ---- THE BRACKET · CFP ------------------------------------------------------------------------

export const BRACKET_SENTENCE = 'Pick who wins all 11 playoff games, from the first round to the title.';
const PICK = Object.freeze({ label: 'PICK', tone: 'volt' });
const EDIT = Object.freeze({ label: 'EDIT', tone: 'volt' });
const BOARD = Object.freeze({ label: 'BOARD', tone: 'volt' });
const PREVIEW = Object.freeze({ label: 'PREVIEW', tone: 'outline' });

/**
 * PURE. state: { locksAt, total, made, complete, points, rank, of, signedIn } -> the card's body.
 *   before the lock (or signed out)  the sentence · "Locks Fri Dec 18 · 5:00 PM PT" · PICK
 *   before the lock, complete         "Your bracket is in ✓" · the same date · EDIT
 *   after the lock, with an entry     "<pts> pts · <rank>" · "Locked Fri Dec 18" · BOARD
 *   after the lock, no entry          the sentence · "Locked Fri Dec 18" · BOARD
 * The date is the shared lock line (lib/time/contestLock.js): the same for every reader.
 */
export function bracketCard(s, { now = new Date() } = {}) {
  const locked = s.locksAt != null && new Date(now) >= new Date(s.locksAt);
  if (locked) {
    const date = `Locked ${contestLockDay(s.locksAt)}`;
    if (!s.signedIn || s.made == null || s.made === 0) return { sentence: BRACKET_SENTENCE, date, button: BOARD, href: '/bracket/cfp/board' };
    const place = placeOf(s.rank, s.of);
    return { sentence: `${s.points ?? 0} pts${place ? ` · ${place}` : ''}`, date, button: BOARD, href: '/bracket/cfp/board' };
  }
  const date = `Locks ${contestLockLabel(s.locksAt)}`;
  if (s.signedIn && s.complete) return { sentence: 'Your bracket is in ✓', date, button: EDIT };
  return { sentence: BRACKET_SENTENCE, date, button: PICK };
}

async function loadBracket(uid, { now }) {
  const { bracketContest, bestEntry } = await import('./bracketGame/contest.js');
  const contest = await bracketContest('cfb', cfpSeasonOf(now));
  if (!contest || !contest.locksAt) return null;
  const total = contest.shape.slots.length;
  const base = { locksAt: contest.locksAt, total, made: 0, complete: false, points: null, rank: null, of: null, signedIn: uid != null };
  if (uid == null) return base;
  const e = await bestEntry(uid, contest);
  if (!e) return base;
  const { sql } = await import('./db.js');
  // Points and rank are the SPORTSVYN CONTEST's (the contest_entries mirror of the primary). A reader whose brackets
  // play only in leagues has no mirror (join-first): their bracket's own score, and no Sportsvyn rank.
  const [m] = await sql`SELECT score, ranks FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(uid)}`;
  const [own] = !m && e.entryId != null ? await sql`SELECT score FROM bracket_entries WHERE id = ${e.entryId}` : [];
  const r = m ?? (own ? { score: own.score, ranks: null } : null);
  return {
    ...base, made: e.made, complete: e.complete,
    points: r?.score == null ? 0 : Number(r.score), rank: r?.ranks?.rank ?? null, of: r?.ranks?.of ?? null,
  };
}

// ---- THE RUN · CFP ----------------------------------------------------------------------------

export const RUN_SENTENCE = "Pick 6 players each round. Once a player's used, he's gone.";

/**
 * PURE. state: { round, locksAt, open, listed, live, settled, set, rank, of, signedIn } -> the card's body.
 * open = the round's contest exists; listed = RUN_CFP_LOBBY (lib/run/footballScreens.js footballLobbyOn).
 *   not listed, or no round open yet   the sentence · "Round 1 opens Fri Dec 18" · PREVIEW (outline)
 *   open, listed                        the sentence · "Locks at each kickoff · first game Fri 5:00 PM PT" · PICK
 *   open, listed, six set               "Your six is set ✓" · the same date · EDIT
 *   live                                "Rd N live · <rank>" · "Round N in play" · BOARD
 *   settled                             "Rd N final · next round soon" · BOARD
 */
export function runCard(s) {
  const n = s.round ?? 1;
  const day = s.locksAt ? contestLockDay(s.locksAt) : null;
  if (!s.listed || !s.open) {
    return { sentence: RUN_SENTENCE, date: s.live ? `Round ${n} in play` : day ? `Round ${n} opens ${day}` : `Round ${n} opens soon`, button: PREVIEW };
  }
  if (s.settled) return { sentence: `Rd ${n} final · next round soon`, date: `Round ${n} final`, button: BOARD };
  if (s.live) {
    const place = s.signedIn ? placeOf(s.rank, s.of) : null;
    return { sentence: `Rd ${n} live${place ? ` · ${place}` : ''}`, date: `Round ${n} in play`, button: BOARD };
  }
  const date = s.locksAt ? `Locks at each kickoff · first game ${contestLockLabel(s.locksAt).replace(/^(\S+) \S+ \d{1,2} · /, '$1 ')}` : `Round ${n} open`;
  if (s.signedIn && s.set) return { sentence: 'Your six is set ✓', date, button: EDIT };
  return { sentence: RUN_SENTENCE, date, button: PICK };
}

async function loadRun(uid, { now, env = process.env }) {
  const [{ cfpContext, cfpLive }, { FOOTBALL_SLOTS }, { firstKickoffFor, BRACKET_LOCK }, { sql }] = await Promise.all([
    import('./run/cfp.js'), import('./run/football.js'), import('./bracketGame/contest.js'), import('./db.js'),
  ]);
  const { contest } = await cfpContext(uid, { now });
  const signedIn = uid != null;
  const listed = footballLobbyOn('cfb', env);
  if (!contest) {
    // Rd 1 not opened yet: its date is the CFP's first kickoff (the announced one until CFBD lists it).
    const season = cfpSeasonOf(now);
    const locksAt = (await firstKickoffFor(season).catch((e) => { console.error('[featured] run first kickoff', e?.message); return null; })) ?? BRACKET_LOCK[season] ?? null;
    return locksAt ? { round: 1, locksAt, open: false, listed, live: false, settled: false, set: false, rank: null, of: null, signedIn } : null;
  }
  const round = Number(contest.week ?? contest.meta?.roundIndex) || 1;
  const locksAt = contest.locks_at ? new Date(contest.locks_at).toISOString() : null;
  const settled = contest.settled === true;
  const live = !settled && locksAt != null && new Date(now) >= new Date(locksAt);
  const out = { round, locksAt, open: true, listed, live, settled, set: false, rank: null, of: null, signedIn };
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

// ---- NFL PLAYOFF FANTASY · PRACTICE (Derik, 26 Dec) -------------------------------------------------
// Its own section right below the CFP cards (group 'nfl'), not a row inside the CFB group. Shown while a
// NAMED practice round (lib/run/practice.js) is the current NFL Run round and a kickoff is still ahead.

export const PRACTICE_SENTENCE = 'Weeks 17\u201318, just for fun. Real game starts with the Wild Card, Jan 16.';

/**
 * PURE. state: { locksAt, set, signedIn } -> the card's body.
 *   open                 the sentence · "Locks at each kickoff · next Sun 10:00 AM PT" · PICK
 *   open, six set        "Your six is set ✓" · the same date · EDIT
 */
export function practiceCard(s) {
  const date = s.locksAt ? `Locks at each kickoff \u00b7 next ${contestLockLabel(s.locksAt).replace(/^(\S+) \S+ \d{1,2} · /, '$1 ')}` : 'Locks at each kickoff';
  if (s.signedIn && s.set) return { sentence: 'Your six is set \u2713', date, button: EDIT };
  return { sentence: PRACTICE_SENTENCE, date, button: PICK };
}

async function loadPractice(uid, { now }) {
  const [{ currentRunRound }, { nextRunLock }, { isPracticeRound }, { NFL_FOOTBALL_SLOTS }, { sql }] = await Promise.all([
    import('./run/create.js'), import('./run/entry.js'), import('./run/practice.js'), import('./run/football.js'), import('./db.js'),
  ]);
  const c = await currentRunRound({ now, sport: 'nfl' });
  if (!c || !isPracticeRound(c) || c.settled) return null;
  const next = await nextRunLock(c, { now });
  if (!next?.kickoffAt) return null; // every club has kicked off: nothing left to pick
  const signedIn = uid != null;
  const out = { locksAt: new Date(next.kickoffAt).toISOString(), set: false, signedIn };
  if (!signedIn) return out;
  const [e] = await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${c.id} AND user_id = ${Number(uid)}`;
  return { ...out, set: NFL_FOOTBALL_SLOTS.every((k) => e?.lineup?.[k] != null) };
}

// ---- THE CONFIG -------------------------------------------------------------------------------

/** The section's header label: one event, its games under it. */
export const FEATURED_LABEL = 'COLLEGE FOOTBALL PLAYOFF';

/** One section per group, in this order (the CFP first, the NFL practice right below it). */
export const FEATURED_GROUPS = Object.freeze([
  Object.freeze({ group: 'cfp', label: FEATURED_LABEL }),
  Object.freeze({ group: 'nfl', label: 'NFL PLAYOFFS' }),
]);

export const FEATURED = Object.freeze([
  Object.freeze({ key: 'bracket-cfp', name: 'NCAA BRACKET CHALLENGE', icon: 'bracket', href: '/bracket/cfp',
    on: (env) => bracketCfpLobbyOn(env), load: loadBracket, card: bracketCard }),
  // RUN_CFP alone shows it (as PREVIEW); RUN_CFP_LOBBY turns it into PICK (runCard, state.listed).
  Object.freeze({ key: 'run-cfp', name: 'NCAA PLAYOFF FANTASY', icon: 'football', href: '/run/cfp',
    on: (env) => footballFlagOn('cfb', env), load: loadRun, card: runCard }),
  // RUN_NFL opens the pages; the card shows only while a practice round has a kickoff ahead (loadPractice).
  Object.freeze({ key: 'nfl-practice', group: 'nfl', name: 'NFL PLAYOFF FANTASY \u00b7 PRACTICE', icon: 'football', href: '/run/nfl',
    on: (env) => footballFlagOn('nfl', env), load: loadPractice, card: practiceCard }),
]);

/** PURE. The cards split into their sections: [{ group, label, items }], empty sections dropped. */
export function featuredSections(cards = [], groups = FEATURED_GROUPS) {
  return groups.map((g) => ({ group: g.group, label: g.label, items: cards.filter((c) => (c.group ?? 'cfp') === g.group) }))
    .filter((s) => s.items.length > 0);
}

/**
 * The cards for this reader: [{ key, name, icon, href, sentence, date, button: { label, tone } }], in
 * config order. Not shown -> not loaded at all. A loader that throws or returns null hides only its card.
 */
export async function featuredFor(uid = null, { now = new Date(), tz = null, env = process.env, entries = FEATURED, onError = null } = {}) {
  const on = entries.filter((e) => e.on(env));
  const out = await Promise.all(on.map(async (e) => {
    try {
      const state = await e.load(uid == null ? null : Number(uid), { now, tz, env });
      if (state == null) return null;
      const c = e.card(state, { now });
      return { key: e.key, group: e.group ?? 'cfp', name: e.name, icon: e.icon, href: c.href ?? e.href, sentence: c.sentence, date: c.date, button: c.button };
    } catch (err) {
      onError?.(`featured:${e.key}`, err);
      return null;
    }
  }));
  return out.filter(Boolean);
}
