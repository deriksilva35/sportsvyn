// lib/run/status.js - player availability for The Run (CFP and NFL). Statuses:
//
//   active     no row, or a row saying so
//   q          questionable: addable, the card shows a warning line
//   out        cannot be added to a five
//   opted_out  cannot be added to a five (opted out of the game / bowl / season)
//
// SOURCE: no provider carries this (BDL ncaaf has no injuries route; CFBD has
// transfers only), so rows are written from /admin/player-status (source
// 'admin'). source 'provider' is reserved; the merge rule is below.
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

/** PURE. canAdd(status, note) -> { ok, reason, warning }. Unknown/absent = active. */
export function canAdd(status, note = null) {
  if (status === 'out') return { ok: false, reason: 'player_out', warning: null };
  if (status === 'opted_out') return { ok: false, reason: 'player_opted_out', warning: null };
  if (status === 'q') return { ok: true, reason: null, warning: `Questionable${note ? ` - ${note}` : ''}` };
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
 * Write a status. THE MERGE RULE: an admin write always lands. A provider write
 * lands only if there is no row, the row is itself a provider row, or the admin
 * row is OLDER than the provider's observation (observedAt). So a provider never
 * undoes a decision an admin made after the provider last looked.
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
  const obs = observedAt ? new Date(observedAt).toISOString() : new Date().toISOString();
  const rows = await sql`
    INSERT INTO player_status (sport, player_id, status, note, source, updated_at, updated_by)
    VALUES (${sport}, ${pid}, ${status}, ${note}, ${source}, now(), ${by})
    ON CONFLICT (sport, player_id) DO UPDATE
       SET status = EXCLUDED.status, note = EXCLUDED.note, source = EXCLUDED.source,
           updated_at = now(), updated_by = EXCLUDED.updated_by
     WHERE ${source} = 'admin'
        OR player_status.source = 'provider'
        OR player_status.updated_at < ${obs}::timestamptz
    RETURNING status, updated_at`;
  if (!rows.length) return { changed: false, previous, status: previous, updatedAt: null, applied: false };
  return { changed: previous !== status, previous, status, updatedAt: rows[0].updated_at, applied: true };
}
