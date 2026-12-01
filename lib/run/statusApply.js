// lib/run/statusApply.js - THE ONE WAY a player's availability is written for The Run (the CFP
// and, from run-nfl-1, the NFL playoffs: sport 'cfb' | 'nfl').
// Used by BOTH /admin/player-status (its server action) and scripts/player-status-apply.mjs (the
// Watcher's approved apply_command), so the row, the merge rule and the swap alert are identical
// whoever pressed the button. A source pin in lib/run/statusApply.test.mjs keeps it that way.
//
// source stays 'admin' (migration 156 allows only 'provider' | 'admin'); `by` says who:
// 'admin' from the page, 'watcher' from the script.

import { sql as defaultSql } from '../db.js';
import { STATUSES, setStatus, isBlocking } from './status.js';
import { sendSwapAlerts } from './statusAlerts.js';

/** The sports a status can be set for; each one's players are the clubs of the league of the same slug. */
export const STATUS_SPORTS = Object.freeze(['cfb', 'nfl']);

/** Watcher deliverable vocabulary -> stored status. */
export const WATCHER_STATUS = Object.freeze({ OUT: 'out', Q: 'q', OPTED_OUT: 'opted_out', ACTIVE: 'active' });

/** Accepts OUT|Q|OPTED_OUT|ACTIVE or the stored lowercase form; null when neither. */
export function normalizeStatus(s) {
  const raw = String(s ?? '').trim();
  if (WATCHER_STATUS[raw.toUpperCase()]) return WATCHER_STATUS[raw.toUpperCase()];
  return STATUSES.includes(raw) ? raw : null;
}

/**
 * Validate, write, alert. Never throws on bad input: returns { ok:false, reason }.
 * @returns {{ok:true, changed, previous, status, applied, alerted}|{ok:false, reason}}
 */
export async function applyPlayerStatus(
  { sport = 'cfb', playerId, status, note = null, by = 'admin' },
  { sql = defaultSql, send = null, gamesFor } = {},
) {
  const pid = Number(playerId);
  const st = normalizeStatus(status);
  if (!Number.isInteger(pid)) return { ok: false, reason: 'bad_player' };
  if (!st) return { ok: false, reason: 'bad_status' };
  if (!STATUS_SPORTS.includes(sport)) return { ok: false, reason: 'bad_sport' };
  const cleanNote = String(note ?? '').trim().slice(0, 200) || null;
  const [p] = await sql`
    SELECT p.id FROM players p JOIN teams t ON t.id = p.current_team_id JOIN leagues l ON l.id = t.league_id
     WHERE p.id = ${pid} AND l.slug = ${sport}`;
  if (!p) return { ok: false, reason: 'unknown_player' };
  const r = await setStatus({ sport, playerId: pid, status: st, note: cleanNote, source: 'admin', by }, { sql });
  let alerted = null;
  if (r.applied && r.changed && isBlocking(st)) {
    alerted = await sendSwapAlerts(
      { sport, playerId: pid, status: st, version: new Date(r.updatedAt).getTime() },
      { sql, send, gamesFor },
    );
  }
  return { ok: true, changed: r.changed, previous: r.previous, status: r.status, applied: r.applied, alerted };
}
