// lib/run/nflInjuries.js - THE NFL INJURY SYNC: the league injury report -> player_status (sport 'nfl').
//
// SOURCE: /nfl/v1/player_injuries (probed 3 Dec: 554 rows, fields player / status / comment / date).
// Written as source 'provider' (migration 156 allows only provider | admin); the vendor is never named
// in a note or anywhere a reader sees.
//
// THE MAP (Derik, 3 Dec): Out, IR, IR-R, PUP(-R/-P), NFI(-R/-P), Suspended / Reserve-Sus -> OUT;
// Questionable, Doubtful -> Q. Anything else in the feed is left alone (no write).
//
// GUARDRAILS (Derik, 3 Dec):
//   1. An ADMIN row is never touched - not by a feed status, not by "missing from the feed". A player
//      missing from the feed goes back to active ONLY if his row's current source is 'provider'.
//      A fetch that errors, returns nothing, or returns fewer than half the rows of the last good run
//      CHANGES NOTHING: it throws FeedShrunkError, so the run is recorded failed and alerted.
//   2. The swap alert fires on a REAL change into OUT only: rows are written only when the status or
//      the note differs, and applyChange alerts only when the status itself moved into a blocking one.
//      Who gets it is statusAlerts.swapTargets - unsettled rounds, picks whose club has not kicked off.
//   3. Matching is players.external_ids.bdl_player_id on a player whose current team is an NFL club.
//      The run reports matched / unmatched and lists the unmatched QB/RB/WR/TE.
//
// CADENCE: services/daily-tick (every 5 min) calls maybeSyncNflInjuries, which runs when the last
// run is 30+ min old, or when a Run NFL round locks within 2 h and no run has happened since that
// window opened. scripts/nfl-injury-sync.mjs is the by-hand run.

import { bdlFetch } from '../bdl/http.js';
import { setStatus, isBlocking, statusLine } from './status.js';
import { sendSwapAlerts } from './statusAlerts.js';

export const SOURCE = 'nfl-injuries';
export const SKILL = Object.freeze(['QB', 'RB', 'WR', 'TE']);
export const SHRINK_FLOOR = 0.5;
export const EVERY_MS = 30 * 60_000;
export const PRE_LOCK_MS = 2 * 60 * 60_000;

export class FeedShrunkError extends Error {
  constructor(msg) { super(msg); this.name = 'FeedShrunkError'; }
}

/** The feed's status -> ours, or null (not ours to write). PURE. */
export function mapStatus(s) {
  const k = String(s ?? '').trim().toLowerCase();
  if (!k) return null;
  if (k === 'questionable' || k === 'doubtful') return 'q';
  if (k === 'out' || k === 'suspended' || /^ir(\b|-)/.test(k) || /^pup(\b|-)/.test(k) || /^nfi(\b|-)/.test(k)
    || /^reserve-sus/.test(k) || /^susp/.test(k)) return 'out';
  return null;
}

/** "IR - The Lions moved Manu (knee) to ..." - the feed's status, then its comment. PURE. */
export function noteOf(x) {
  const st = String(x?.status ?? '').trim();
  const c = String(x?.comment ?? '').replace(/\s+/g, ' ').trim();
  const full = st ? statusLine(st, c) : c;
  if (full.length <= 200) return full || null;
  // Cut at a word, not mid-word ("..., A"): the card prints this.
  const cut = full.slice(0, 199);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 150 ? cut.lastIndexOf(' ') : 199).replace(/[\s,;:-]+$/, '')}…`;
}

/** Every page of the feed. Throws on any HTTP error (bdlFetch). */
export async function fetchFeed({ fetchPage = null, maxPages = 40 } = {}) {
  const page = fetchPage ?? (async (cursor) => (await bdlFetch(`/nfl/v1/player_injuries?per_page=100${cursor ? `&cursor=${cursor}` : ''}`)).json());
  const out = [];
  let cursor = null; let pages = 0;
  do {
    const r = await page(cursor);
    out.push(...(r?.data ?? []));
    cursor = r?.meta?.next_cursor ?? null;
    pages += 1;
  } while (cursor && pages < maxPages);
  return out;
}

/**
 * PURE. The plan for one run.
 * @param feed      feed rows
 * @param players   Map(bdlPlayerId string -> { id, name, position })
 * @param current   Map(playerId string -> { status, note, source }) - every sport 'nfl' player_status row
 * @param previousCount  feed size of the last good run (null: none)
 * @returns {{ writes:[{playerId,status,note,why}], matched, unmatched, unmatchedSkill, feedRows, mapped, adminKept }}
 */
export function planSync({ feed = [], players = new Map(), current = new Map(), previousCount = null } = {}) {
  if (!feed.length) throw new FeedShrunkError('the injury feed returned 0 rows: nothing changed');
  if (previousCount != null && previousCount > 0 && feed.length < previousCount * SHRINK_FLOOR) {
    throw new FeedShrunkError(`the injury feed returned ${feed.length} rows, under half of the last run's ${previousCount}: nothing changed`);
  }
  const want = new Map();           // playerId -> { status, note }
  let matched = 0; const unmatched = []; let mapped = 0;
  for (const x of feed) {
    const bid = x?.player?.id != null ? String(x.player.id) : null;
    const p = bid ? players.get(bid) : null;
    if (!p) {
      unmatched.push({ bdlId: bid, name: [x?.player?.first_name, x?.player?.last_name].filter(Boolean).join(' '),
        position: x?.player?.position_abbreviation ?? null, team: x?.player?.team?.abbreviation ?? null, status: x?.status ?? null });
      continue;
    }
    matched += 1;
    const status = mapStatus(x.status);
    if (!status) continue;
    mapped += 1;
    const prev = want.get(String(p.id));
    // One player twice in the feed: OUT beats Q.
    if (prev && prev.status === 'out' && status !== 'out') continue;
    want.set(String(p.id), { status, note: noteOf(x) });
  }
  const writes = []; let adminKept = 0;
  for (const [pid, w] of want) {
    const cur = current.get(pid);
    if (cur?.source === 'admin') { adminKept += 1; continue; }
    if (cur && cur.status === w.status && (cur.note ?? null) === w.note) continue;
    writes.push({ playerId: Number(pid), status: w.status, note: w.note, why: cur ? 'changed' : 'new' });
  }
  for (const [pid, cur] of current) {
    if (want.has(pid) || cur.source !== 'provider' || cur.status === 'active') continue;
    writes.push({ playerId: Number(pid), status: 'active', note: null, why: 'cleared_from_feed' });
  }
  const unmatchedSkill = unmatched.filter((u) => SKILL.includes(String(u.position ?? '').toUpperCase()));
  return { writes, matched, unmatched: unmatched.length, unmatchedSkill, feedRows: feed.length, mapped, adminKept };
}

/** Load what planSync needs from the database. */
export async function loadState(sql) {
  const players = new Map();
  for (const r of await sql`
    SELECT p.id, p.full_name, p."position", p.external_ids->>'bdl_player_id' AS bid
      FROM players p JOIN teams t ON t.id = p.current_team_id JOIN leagues l ON l.id = t.league_id
     WHERE l.slug = 'nfl' AND p.external_ids ? 'bdl_player_id'`) {
    players.set(String(r.bid), { id: r.id, name: r.full_name, position: r.position });
  }
  const current = new Map();
  for (const r of await sql`SELECT player_id, status, note, source FROM player_status WHERE sport = 'nfl'`) {
    current.set(String(r.player_id), { status: r.status, note: r.note, source: r.source });
  }
  const [last] = await sql`
    SELECT (summary->>'feedRows')::int AS n FROM sync_runs
     WHERE source = ${SOURCE} AND ok AND summary ? 'feedRows' ORDER BY id DESC LIMIT 1`;
  return { players, current, previousCount: last?.n ?? null };
}

/**
 * One run: fetch, plan, write, alert. `apply` false = the plan only. Throws FeedShrunkError (and any
 * fetch error) BEFORE a single write.
 */
export async function syncNflInjuries(sql, { apply = true, fetchPage = null, send = null, gamesFor, now = new Date() } = {}) {
  const feed = await fetchFeed({ fetchPage });
  const state = await loadState(sql);
  const plan = planSync({ feed, ...state });
  let written = 0; let skipped = 0; const alerts = [];
  if (apply) {
    for (const w of plan.writes) {
      const r = await setStatus({ sport: 'nfl', playerId: w.playerId, status: w.status, note: w.note, source: 'provider', by: SOURCE, observedAt: now }, { sql });
      if (!r.applied) { skipped += 1; continue; }     // an admin row landed between the read and the write
      written += 1;
      if (r.changed && isBlocking(w.status) && !isBlocking(r.previous)) {
        const a = await sendSwapAlerts({ sport: 'nfl', playerId: w.playerId, status: w.status, version: new Date(r.updatedAt).getTime() }, { sql, send, gamesFor });
        alerts.push({ playerId: w.playerId, targets: a.targets });
      }
    }
  }
  return {
    feedRows: plan.feedRows, matched: plan.matched, unmatched: plan.unmatched, mapped: plan.mapped,
    adminKept: plan.adminKept, planned: plan.writes.length, written, skipped,
    toOut: plan.writes.filter((w) => w.status === 'out').length,
    toQ: plan.writes.filter((w) => w.status === 'q').length,
    cleared: plan.writes.filter((w) => w.why === 'cleared_from_feed').length,
    alerts: alerts.length, alertTargets: alerts.reduce((a, x) => a + x.targets, 0),
    unmatchedSkill: plan.unmatchedSkill.map((u) => `${u.name} ${u.position} ${u.team ?? '-'} (${u.status}, bdl ${u.bdlId})`),
    apply,
  };
}

/**
 * PURE. Is a run due? Every 30 min, and once inside the 2 h before each lock.
 * @param lastAt   the last run's start (Date|string|null)
 * @param locks    upcoming Run NFL locks_at values
 */
export function syncDue({ lastAt = null, locks = [], now = new Date() } = {}) {
  const t = new Date(now).getTime();
  const last = lastAt ? new Date(lastAt).getTime() : null;
  if (last == null || t - last >= EVERY_MS) return { due: true, why: 'every_30_min' };
  for (const l of locks) {
    const lock = new Date(l).getTime();
    if (!Number.isFinite(lock) || lock <= t) continue;
    const open = lock - PRE_LOCK_MS;
    if (t >= open && last < open) return { due: true, why: 'pre_lock' };
  }
  return { due: false, why: null };
}

/** daily-tick's hook: run (recorded + alerted) when due. Never throws. */
export async function maybeSyncNflInjuries(sql, { now = new Date(), log = console.log } = {}) {
  try {
    const [last] = await sql`SELECT started_at FROM sync_runs WHERE source = ${SOURCE} ORDER BY id DESC LIMIT 1`;
    const locks = (await sql`
      SELECT locks_at FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND NOT settled
         AND locks_at > ${new Date(now).toISOString()}::timestamptz`).map((r) => r.locks_at);
    const due = syncDue({ lastAt: last?.started_at ?? null, locks, now });
    if (!due.due) return { ran: false };
    const { runAndAlert } = await import('../pollers/bdlFailure.js');
    const res = await runAndAlert(sql, { source: SOURCE, kind: due.why, run: () => syncNflInjuries(sql, { now }), log });
    return { ran: true, why: due.why, ok: res.ok, id: res.id };
  } catch (e) {
    log(`[nfl-injuries] hook error: ${String(e?.message ?? e).slice(0, 200)}`);
    return { ran: false, error: String(e?.message ?? e) };
  }
}
