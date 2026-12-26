// lib/run/board.js - the league board and the everyone board, one reader.
//
// PRIVATE LEAGUES RIDE THE EXISTING SPINE. player_leagues and league_members
// already carry creation, join codes, membership and the invite link
// (lib/leagues/core.js); The Run adds no table and no second notion of a
// league. "Everyone" is the same query with the member filter removed, which
// is why the mock can put it in the same row of chips.

import { sql } from '../db.js';
import { ROUNDS, ROUND_LABEL, DNF } from './rules.js';
import { runSport } from './sports.js';
import { countsForMember } from './leagueView.js';
import { round1 } from '../mlb/fantasyPoints.js';
import { competitionRank, latestSubmitted } from '../games/rank.js';
import { isFootballSport } from './footballScreens.js';
import { joinFirstOn, isEmptySix } from './joinFirstProbe.js';

/**
 * One standing, four round columns and a total.
 *
 * A ROUND CELL HAS THREE STATES and the mock draws all three: a NUMBER once
 * the round has settled, "set" while it is committed but unplayed, and "DNF"
 * where the nine were never set. A dash is the fourth - the round has not
 * opened for this reader yet.
 */
// PER SPORT, AND THE PREVIEW IS ITS OWN BOARD. `preview` picks one tournament
// or the other - a meta.preview round never adds to the real board's totals,
// and on the preview board it ranks on its own.
export async function runBoard(season, { memberIds = null, preview = false, previewSet = '', now = new Date(), limit = 50, sport = 'mlb', joinedAt = null, leagueId = null } = {}) {
  const pset = String(previewSet ?? '');
  const spec = runSport(sport);
  // JOIN-FIRST (football, migration 162): a LEAGUE board ranks that league's own entries - run_league_sixes rows,
  // a linked one read through the Sportsvyn six - never "every member's Sportsvyn six". Without 162 (or for the
  // MLB Run) it is today's member filter. joinedAt stays as a BACKSTOP only: the rows are the ranking now.
  const leagueRows = leagueId != null && await joinFirstOn(sport);
  // `memberIds != null`, NEVER A FALSY SHORTCUT - an EMPTY league is an EMPTY
  // board, not the world. `[]` is truthy in JS, so a truthy test happens to be
  // right while reading as though it were not; the explicit null check is the
  // house rule (lib/leagues/core.test.mjs) and lib/october/board.js's twin.
  const rows = leagueRows
    ? await sql`
      SELECT s.user_id, u.handle, u.name, u.is_house, c.week, c.locks_at, c.settled, COALESCE((c.meta->>'void_all')::boolean, false) AS void_all,
             COALESCE(c.week, (c.meta->>'roundIndex')::int) AS round_index,
             CASE WHEN s.linked THEN e.score ELSE s.score END AS score,
             CASE WHEN s.linked THEN COALESCE(e.lineup, '{}'::jsonb) ELSE s.lineup END AS lineup,
             CASE WHEN s.linked THEN e.meta->'run' ELSE s.meta->'run' END AS run,
             COALESCE(CASE WHEN s.linked THEN e.submitted_at ELSE s.submitted_at END, s.created_at) AS submitted_at
        FROM run_league_sixes s
        JOIN contests c ON c.id = s.contest_id
        LEFT JOIN contest_entries e ON e.contest_id = s.contest_id AND e.user_id = s.user_id
        LEFT JOIN users u ON u.id = s.user_id
       WHERE s.league_id = ${Number(leagueId)} AND s.left_at IS NULL AND u.is_house IS NOT TRUE
         AND c.game_type = 'run' AND c.sport = ${sport} AND c.season_year = ${season}
         AND COALESCE((c.meta->>'preview')::boolean, false) = ${preview}
         AND COALESCE(c.meta->>'preview_set', '') = ${pset}
       ORDER BY c.week ASC NULLS LAST, c.puzzle_date ASC NULLS LAST`
    : memberIds != null
    ? await sql`
      SELECT e.user_id, u.handle, u.name, u.is_house, c.week, c.locks_at, c.settled, COALESCE((c.meta->>'void_all')::boolean, false) AS void_all,
             COALESCE(c.week, (c.meta->>'roundIndex')::int) AS round_index,
             e.score, e.lineup, e.meta->'run' AS run,
             COALESCE(e.submitted_at, e.created_at) AS submitted_at
        FROM contest_entries e
        JOIN contests c ON c.id = e.contest_id
        LEFT JOIN users u ON u.id = e.user_id
       WHERE c.game_type = 'run' AND c.sport = ${sport} AND c.season_year = ${season}
         AND COALESCE((c.meta->>'preview')::boolean, false) = ${preview}
         AND COALESCE(c.meta->>'preview_set', '') = ${pset}
         AND e.user_id = ANY(${memberIds})
       ORDER BY c.week ASC NULLS LAST, c.puzzle_date ASC NULLS LAST`
    : await sql`
      SELECT e.user_id, u.handle, u.name, u.is_house, c.week, c.locks_at, c.settled, COALESCE((c.meta->>'void_all')::boolean, false) AS void_all,
             COALESCE(c.week, (c.meta->>'roundIndex')::int) AS round_index,
             e.score, e.lineup, e.meta->'run' AS run,
             COALESCE(e.submitted_at, e.created_at) AS submitted_at
        FROM contest_entries e
        JOIN contests c ON c.id = e.contest_id
        LEFT JOIN users u ON u.id = e.user_id
       WHERE c.game_type = 'run' AND c.sport = ${sport} AND c.season_year = ${season}
         AND COALESCE((c.meta->>'preview')::boolean, false) = ${preview}
         AND COALESCE(c.meta->>'preview_set', '') = ${pset}
       ORDER BY c.week ASC NULLS LAST, c.puzzle_date ASC NULLS LAST`;

  const by = new Map();
  const football = isFootballSport(sport);
  for (const r of rows) {
    // AN EMPTY FOOTBALL SIX IS NO ENTRY (join-first): the Sportsvyn "Yes" with no picks is not a row on any
    // board until it has a player, and settle never scores it (lib/run/settle.js).
    if (football && r.score == null && isEmptySix(r.lineup)) continue;
    // A LEAGUE VIEW (joinedAt: Map userId -> joined_at): a late joiner scores
    // from the round they join, never from rounds that locked before.
    if (joinedAt && !countsForMember(r.locks_at, joinedAt.get(Number(r.user_id)))) continue;
    if (!by.has(r.user_id)) {
      by.set(r.user_id, {
        userId: r.user_id,
        handle: r.handle ?? r.name ?? 'player',
        house: r.is_house === true,
        total: 0, at: [], roundAt: {},
        rounds: Object.fromEntries(spec.rounds.map((x) => [x, null])),
      });
    }
    const e = by.get(r.user_id);
    // A PREVIEW ROUND HAS NO WEEK - its column comes from meta.roundIndex.
    const round = spec.rounds[Number(r.round_index) - 1];
    if (!round) continue;
    const state = r.run?.state ?? null;
    // AN ALL-VOID CLOSE IS NOT A ROUND (ruling sun-10 item 4): no points, no
    // DNF, a dash in its column.
    if (r.void_all) { e.rounds[round] = null; continue; }
    // THE SUBMISSION (lib/games/rank.js): a round's own for its column, the
    // latest one for the standing.
    e.at.push(r.submitted_at);
    e.roundAt[round] = r.submitted_at ?? null;
    if (r.settled) {
      e.total = round1(e.total + (Number(r.score) || 0));
      e.rounds[round] = state === DNF ? { kind: 'dnf' } : { kind: 'points', points: Number(r.score) || 0 };
    } else {
      // COMMITTED BUT UNPLAYED. Nine filled slots is "set"; anything less is
      // still a dash, because a half-roster is not a commitment.
      const filled = Object.keys(r.lineup ?? {}).length;
      e.rounds[round] = filled >= spec.rosterSize ? { kind: 'set' } : null;
    }
  }

  // THE TIE RULE (lib/games/rank.js): shared higher place, earliest
  // submission first (it was position order, then the handle's alphabet).
  const standing = competitionRank(
    [...by.values()].map(({ at, ...e }) => ({ ...e, submittedAt: latestSubmitted(at) })),
    (e) => e.total, (e) => e.submittedAt);
  const leader = standing[0]?.total ?? 0;
  return standing.slice(0, limit).map((e) => ({ ...e, back: round1(leader - e.total) }));
}

export const ROUND_COLUMNS = Object.freeze(
  ROUNDS.map((r) => ({ round: r, short: { wild_card: 'WC', division: 'DIV', championship: 'LCS', world_series: 'WS' }[r], label: ROUND_LABEL[r] })),
);

/** The round columns for any sport (ROUND_COLUMNS is baseball's). */
export const roundColumnsFor = (sport = 'mlb') => {
  const spec = runSport(sport);
  return spec.rounds.map((r) => ({ round: r, short: spec.roundShort[r], label: spec.roundLabel[r] }));
};

/**
 * THE POOL BAR, in three parts - the mock draws used / alive / eliminated,
 * and the third is the one the burn rule makes matter: a player you never
 * used, on a club that is out, is gone just as surely as one you spent.
 */
export function poolSplit({ used = new Map(), aliveClubs = [], deadClubs = [], poolSize = 0 }) {
  const spent = used.size;
  const alive = Math.max(0, poolSize - spent);
  return {
    used: spent,
    aliveClubs: aliveClubs.map((c) => c.abbr ?? c).sort(),
    deadClubs: deadClubs.map((c) => c.abbr ?? c).sort(),
    unusedAlive: alive,
    pct: poolSize > 0
      ? { used: pct(spent, poolSize), alive: pct(alive, poolSize) }
      : { used: 0, alive: 0 },
  };
}
const pct = (n, d) => Math.round((n / d) * 1000) / 10;
