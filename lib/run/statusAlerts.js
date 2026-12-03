// lib/run/statusAlerts.js - "swap him": a player already in someone's six turns
// OUT or OPTED OUT before his club's kickoff. One personalised push per owner per
// (contest, player, status change): the claim key is the event id
// run-swap:<contestId>:<playerId>:<change-version-ms>, so replaying the same change
// sends nothing and a LATER change (out -> active -> out) is a new key.

import { footballPushOk } from './footballScreens.js';
import { sql as defaultSql } from '../db.js';
import { isBlocking, STATUS_LABEL } from './status.js';
import { clubStarted } from './rules.js';

async function defaultGamesFor(contest) {
  const { roundMatches, roundGames } = await import('./pool.js');
  return roundGames(await roundMatches(contest).catch(() => []));
}

/**
 * Pure-ish: the owners to alert for one status change. Returns
 * [{contestId, userId, slot, eventKey, params}] without sending.
 */
export async function swapTargets({ sport, playerId, status, version, now = new Date() }, { sql = defaultSql, gamesFor = defaultGamesFor } = {}) {
  if (!isBlocking(status)) return [];
  const pid = String(playerId);
  const rows = await sql`
    SELECT c.id AS contest_id, c.board, c.meta, c.opens_at, c.season_year, c.week,
           e.user_id, s.key AS slot, s.value AS pick
      FROM contests c
      JOIN contest_entries e ON e.contest_id = c.id
      CROSS JOIN LATERAL jsonb_each(e.lineup) AS s
     WHERE c.game_type = 'run' AND c.settled = false AND c.sport = ${sport}
       AND s.value->>'playerId' = ${pid}`;
  const gamesBy = new Map();
  const out = [];
  for (const r of rows) {
    if (!gamesBy.has(r.contest_id)) gamesBy.set(r.contest_id, await gamesFor(r));
    const games = gamesBy.get(r.contest_id);
    // A SEALED SLOT CANNOT MOVE: no alert once his club has started.
    if (clubStarted(r.pick?.teamId, now, { games })) continue;
    // A TEST round, or a football game that is open by link but not listed: no push (3 Dec).
    if (!footballPushOk({ sport, meta: r.meta })) continue;
    out.push({
      contestId: r.contest_id, userId: r.user_id, slot: r.slot,
      eventKey: `run-swap:${r.contest_id}:${pid}:${version}`,
      params: { player: r.pick?.name ?? 'A player', status: STATUS_LABEL[status], club: r.pick?.team ?? 'his club' },
    });
  }
  return out;
}

/** Find and send. `send(eventId, recipients)` defaults to notifyPersonalized. */
export async function sendSwapAlerts(change, { sql = defaultSql, gamesFor, send = null } = {}) {
  const targets = await swapTargets({ ...change, version: change.version ?? Date.now() }, { sql, gamesFor });
  if (!targets.length) return { targets: 0, sent: [] };
  const sender = send ?? (await import('../push/notify.js')).notifyPersonalized;
  const byKey = new Map();
  for (const t of targets) {
    if (!byKey.has(t.eventKey)) byKey.set(t.eventKey, new Map());
    byKey.get(t.eventKey).set(t.userId, { userId: t.userId, params: t.params }); // one per user per key
  }
  const sent = [];
  for (const [key, users] of byKey) {
    sent.push({ key, result: await sender(key, [...users.values()]) });
  }
  return { targets: targets.length, sent };
}
