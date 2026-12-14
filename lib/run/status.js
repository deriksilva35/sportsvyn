// lib/run/status.js - player availability for The Run (CFP and NFL). Statuses:
//
//   active     no row, or a row saying so
//   q          questionable: addable, the card shows a warning line
//   out        cannot be added to a six
//   opted_out  cannot be added to a six (opted out of the game / bowl / season)
//
// SOURCE: college has no provider (BDL ncaaf has no injuries route; CFBD has
// transfers only), so CFP rows come from /admin/player-status (source 'admin').
// The NFL has one: lib/run/nflInjuries.js writes source 'provider' from the league
// injury report (3 Dec). The merge rule is below.
//
// ENGINE HOOK (lib/run/entry.js is the engine builder's, not edited here):
//
//     import { statusFor, canAdd } from './status.js';
//     const st = (await statusFor('cfb', [player.playerId])).get(String(player.playerId));
//     const verdict = canAdd(st?.status, st?.note);
//     if (!verdict.ok) return { ok: false, reason: verdict.reason };   // 'player_out' | 'player_opted_out'
//     // verdict.warning (string|null) is the Q line for the card / save response.
//
// canAdd is pure; REFUSAL_LINE maps the reason to the sentence the card prints.

import { sql as defaultSql } from '../db.js';

export const STATUSES = Object.freeze(['active', 'q', 'out', 'opted_out']);
export const STATUS_LABEL = Object.freeze({ active: 'Active', q: 'Q', out: 'OUT', opted_out: 'OPTED OUT' });
/** Statuses that block adding AND trigger the swap alert. */
export const BLOCKING = Object.freeze(['out', 'opted_out']);
export const isBlocking = (s) => BLOCKING.includes(s);

export const REFUSAL_LINE = Object.freeze({
  player_out: 'Out - he is not playing, pick someone else.',
  player_opted_out: 'Opted out - he is not playing, pick someone else.',
});

const escRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * PURE. The note with any leading copy of the status label stripped, however the feed or an earlier
 * build separated it (" - ", ": ", " — ", " · "), repeatedly and case-insensitively. Idempotent.
 */
export function stripStatusPrefix(label, note) {
  let n = String(note ?? '').replace(/\s+/g, ' ').trim();
  const l = String(label ?? '').trim();
  if (!l) return n;
  const re = new RegExp(`^${escRe(l)}(?:\\s*[:·\u2013\u2014-]\\s+|\\s+[:·\u2013\u2014-]\\s*|:)`, 'i');
  for (let i = 0; i < 6 && re.test(n); i += 1) n = n.replace(re, '').trim();
  if (n.toLowerCase() === l.toLowerCase()) return '';
  return n;
}

/** PURE. "Questionable · Gibbs was..." - the label once, " · ", then the note without its own copy of the label. */
export function statusLine(label, note) {
  const rest = stripStatusPrefix(label, note);
  return rest ? `${label} · ${rest}` : String(label);
}

const Q_WORD = /^\s*(questionable|doubtful|probable)\b/i;

/** PURE. canAdd(status, note) -> { ok, reason, warning }. Unknown/absent = active. */
export function canAdd(status, note = null) {
  if (status === 'out') return { ok: false, reason: 'player_out', warning: null };
  if (status === 'opted_out') return { ok: false, reason: 'player_opted_out', warning: null };
  if (status === 'q') {
    // The feed's own word (Doubtful) leads when the note carries it; otherwise Questionable.
    const w = Q_WORD.exec(String(note ?? ''));
    const label = w ? w[1][0].toUpperCase() + w[1].slice(1).toLowerCase() : 'Questionable';
    return { ok: true, reason: null, warning: statusLine(label, note) };
  }
  return { ok: true, reason: null, warning: null };
}

/** Map<playerIdString, {status, note, source, updatedAt, updatedBy}>; absent players are active. */
export async function statusFor(sport, playerIds, { sql = defaultSql } = {}) {
  const ids = [...new Set((playerIds ?? []).map(Number).filter(Number.isInteger))];
  const out = new Map();
  if (!ids.length) return out;
  const rows = await sql`
    SELECT player_id, status, note, source, updated_at, updated_by
      FROM player_status WHERE sport = ${sport} AND player_id = ANY(${ids})`;
  for (const r of rows) {
    out.set(String(r.player_id), { status: r.status, note: r.note, source: r.source, updatedAt: r.updated_at, updatedBy: r.updated_by });
  }
  return out;
}

/**
 * Write a status. THE MERGE RULE (Derik, 3 Dec): an admin write always lands. A
 * provider write lands only if there is no row or the row is itself a provider
 * row - AN ADMIN ROW WINS OVER THE FEED UNTIL IT IS CLEARED (clearAdminStatus,
 * "Back to feed" on /admin/player-status). observedAt is kept for callers; it no
 * longer lets a provider replace an older admin row.
 *
 * @returns {{changed, previous, status, updatedAt, applied}} changed is true when the
 *   effective status differs from before (no row = active); version = updatedAt ms,
 *   the swap alert's idempotency key.
 */
export async function setStatus({ sport, playerId, status, note = null, source = 'admin', by = null, observedAt = null }, { sql = defaultSql } = {}) {
  if (!STATUSES.includes(status)) throw new Error(`bad status: ${status}`);
  if (!['admin', 'provider'].includes(source)) throw new Error(`bad source: ${source}`);
  const pid = Number(playerId);
  if (!Number.isInteger(pid)) throw new Error('bad playerId');
  const [prev] = await sql`SELECT status FROM player_status WHERE sport = ${sport} AND player_id = ${pid}`;
  const previous = prev?.status ?? 'active';
  void observedAt;
  const rows = await sql`
    INSERT INTO player_status (sport, player_id, status, note, source, updated_at, updated_by)
    VALUES (${sport}, ${pid}, ${status}, ${note}, ${source}, now(), ${by})
    ON CONFLICT (sport, player_id) DO UPDATE
       SET status = EXCLUDED.status, note = EXCLUDED.note, source = EXCLUDED.source,
           updated_at = now(), updated_by = EXCLUDED.updated_by
     WHERE ${source} = 'admin'
        OR player_status.source = 'provider'
    RETURNING status, updated_at`;
  if (!rows.length) return { changed: false, previous, status: previous, updatedAt: null, applied: false };
  return { changed: previous !== status, previous, status, updatedAt: rows[0].updated_at, applied: true };
}

/**
 * "Back to feed": delete an ADMIN row so the provider's next run decides. Only an admin row; a
 * provider row is the feed's already. @returns {{cleared:boolean, previous:string}}
 */
export async function clearAdminStatus({ sport, playerId }, { sql = defaultSql } = {}) {
  const pid = Number(playerId);
  if (!Number.isInteger(pid)) throw new Error('bad playerId');
  const rows = await sql`
    DELETE FROM player_status WHERE sport = ${sport} AND player_id = ${pid} AND source = 'admin' RETURNING status`;
  return { cleared: rows.length > 0, previous: rows[0]?.status ?? null };
}

/**
 * PURE. A stored note that doubles its own status ("Out: Out - knee", "Questionable - Questionable - ...")
 * comes back as "Out · knee". Anything else is returned unchanged, so it is idempotent.
 */
export function cleanNote(note) {
  if (note == null) return note;
  const m = /^\s*([A-Za-z][A-Za-z-]{0,19})\s*(?:[:·–—-])\s*\1(?![A-Za-z])/i.exec(String(note));
  if (!m) return note;
  const label = m[1][0].toUpperCase() + m[1].slice(1);
  return statusLine(m[1] === m[1].toUpperCase() ? m[1] : label, note);
}
