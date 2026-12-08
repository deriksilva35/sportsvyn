// lib/leagues/leagueDelete.js - DELETE LEAGUE (owner) and the data side of LEAVE (members.js leaveLeague).
//
// ONE STATEMENT. The league row goes and the cascades take everything that hangs off it - members, invites,
// events (join log and the "latest" strip; there is no separate chat table), placements, league bracket rules and
// picks, survivor pools, games, eliminations, removals. draft_configs.league_id and run_back_of are SET NULL, so a
// linked draft room and a "run it back" child simply lose their parent.
//
// WHAT NEVER GOES: the ENTRIES. bracket_entries, contest_entries and Run sixes are not children of the league. A
// bracket's placement in the Sportsvyn contest is a bracket_placements row with league_id NULL, not this league's,
// so it stays, and the entry keeps counting there. Members just lose the board. Nobody is notified.
//
// The DELETE restates owner, kind and name, so a stale page or a forged call changes nothing. No league, somebody
// else's league and a non-member are ONE refusal (ids are serial).

import { sql } from '../db.js';
import { nameMatches, DELETABLE_KIND, DELETE_REFUSALS } from './leagueDeleteRules.js';

const refuse = (code) => ({ ok: false, reason: DELETE_REFUSALS[code], code });

/** -> { ok: true } | { ok: false, reason, code } */
export async function deleteLeague(userId, leagueId, typedName) {
  const uid = Number(userId);
  const lid = Number(leagueId);
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(lid) || lid <= 0) return refuse('not_owner');
  const [lg] = await sql`SELECT id, name, kind FROM player_leagues WHERE id = ${lid} AND owner_id = ${uid}`;
  if (!lg) return refuse('not_owner');
  if (lg.kind !== DELETABLE_KIND) return refuse('fantasy');
  if (!nameMatches(typedName, lg.name)) return refuse('name_mismatch');
  const rows = await sql`
    DELETE FROM player_leagues
     WHERE id = ${lid} AND owner_id = ${uid} AND kind = ${DELETABLE_KIND} AND btrim(name) = ${String(typedName).trim()}
    RETURNING id`;
  return rows.length ? { ok: true } : refuse('failed');
}
