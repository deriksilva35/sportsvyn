// lib/leagues/crewBoard.js - a CREW's page: the game switcher and each game's own ranking.
//
// THE RULING (5 Dec): a crew shows on every board and, on each, ranks ONLY the members with an
// ENTRY in that game. Entries are read where the league's own standings read them
// (lib/leagues/results.js loadLeagueResults: contest_entries for the contest games, the Daily's
// daily_board_runs), narrowed to the crew's members - so a member with no entry is never a row,
// and "N of M playing" is entrants over members.
//
// COVERED GAMES = every game loadLeagueResults reads: pickem, weekly, draft, october, run (mlb,
// cfb, nfl), six, epl_weekly_5 and the Daily. The switcher lists a game once the crew has an entry
// in it, or while it is open now (lib/leagues/openGames.js: The Run football), most entries first.
// Survivor is a pool, not a contest entry, and is not on the switcher.

import { entriesOn } from '../bracketGame/tables.js';
import { sql } from '../db.js';
import { loadLeagueResults } from './results.js';
import { competitionRank } from '../games/rank.js';
import { isLeagueGame } from './gameTypes.js';
import { gameKey, gameName } from './leagueType.js';
import { openGames } from './openGames.js';
import { pageCatch } from '../games/lobbySection.js';

const round1 = (x) => Math.round(x * 10) / 10;

/** The tab key a URL carries: 'run-cfb', 'daily-all'. */
export const tabKeyOf = (game, sport) => `${game}-${sport ?? 'all'}`;

/**
 * PURE. Entry counts + open games -> the switcher, most active first.
 * rows: { game, sport, entries, players }; open: openGames() shapes.
 */
export function shapeCrewGames(rows = [], open = []) {
  const by = new Map();
  for (const r of rows) {
    if (!isLeagueGame(r.game) || r.game === 'survivor') continue;
    const sport = r.sport ?? 'all';
    by.set(gameKey(r.game, sport), { game: r.game, sport, entries: Number(r.entries) || 0, players: Number(r.players) || 0, open: false, lockAt: null });
  }
  for (const o of open) {
    const k = gameKey(o.game, o.sport);
    const have = by.get(k) ?? { game: o.game, sport: o.sport, entries: 0, players: 0 };
    by.set(k, { ...have, open: true, lockAt: o.lockAt });
  }
  return [...by.values()]
    .map((g) => ({ ...g, key: gameKey(g.game, g.sport), tab: tabKeyOf(g.game, g.sport), name: gameName(g.game, g.sport) }))
    .sort((a, b) => b.entries - a.entries || Number(b.open) - Number(a.open) || a.name.localeCompare(b.name));
}

/**
 * PURE. One game's tab: shaped results (lib/leagues/results.js) for ONE (game, sport) -> the ranked entrants and
 * who has not played. members: [{ userId, handle }].
 * -> { rows: [{ rank, userId, handle, last, total }], playing, of, lastLabel, missing: [{ userId, handle }] }
 */
export function buildCrewTab({ members = [], results = [], game, sport }) {
  const mine = results.filter((r) => r.game === game && (sport == null || r.sport === sport));
  const handleOf = new Map(members.map((m) => [Number(m.userId), m.handle]));
  const per = new Map();
  for (const r of mine) {
    if (!handleOf.has(Number(r.userId))) continue;   // an entry by a non-member is never a row
    if (!per.has(r.userId)) per.set(r.userId, []);
    per.get(r.userId).push(r);
  }
  // The latest period with a score is the "last" column; for The Run its label is the round.
  const periods = [...new Set(mine.filter((r) => r.score != null).map((r) => String(r.period)))].sort();
  const lastPeriod = periods[periods.length - 1] ?? null;
  const rows = [...per.entries()].map(([userId, rs]) => ({
    userId: Number(userId),
    handle: handleOf.get(Number(userId)) ?? null,
    total: round1(rs.reduce((a, r) => a + (r.score == null ? 0 : Number(r.score)), 0)),
    last: lastPeriod == null ? null : (() => { const x = rs.find((r) => String(r.period) === lastPeriod && r.score != null); return x ? Number(x.score) : null; })(),
    submittedAt: rs.map((r) => r.submittedAt).filter(Boolean).sort().pop() ?? null,
  }));
  const ranked = competitionRank(rows, (r) => r.total, (r) => r.submittedAt);
  const m = lastPeriod && game === 'run' ? /-w(\d+)$/.exec(lastPeriod) : null;
  const entrants = new Set(rows.map((r) => r.userId));
  return {
    rows: ranked.map(({ submittedAt, ...r }) => r),
    playing: entrants.size,
    of: members.length,
    lastLabel: m ? `RD ${m[1]}` : 'LAST',
    missing: members.filter((x) => !entrants.has(Number(x.userId))).map((x) => ({ userId: Number(x.userId), handle: x.handle })),
  };
}

/** The crew's switcher: games its members have entries in, plus what is open now. */
export async function crewGames(memberIds, { now = new Date(), open = null } = {}) {
  const ids = (memberIds ?? []).map(Number);
  if (!ids.length) return shapeCrewGames([], open ?? await openGames({ now }).catch(pageCatch('leagues:openGames', { service: 'page', route: '/leagues' }, [])));
  // THE BRACKET is counted from bracket_entries once migrations 160 + 161 are on (join-first: a member's bracket
  // may play only in leagues, with no contest_entries mirror); before that its contest_entries rows count as before.
  const multi = await entriesOn().catch((e) => { console.error('[crew] bracket tables', e?.message); return false; });
  const contest = await sql`
    SELECT c.game_type AS game, c.sport, count(*)::int AS entries, count(DISTINCT e.user_id)::int AS players
      FROM contest_entries e JOIN contests c ON c.id = e.contest_id
     WHERE e.user_id = ANY(${ids}) AND NOT COALESCE((c.meta->>'void_all')::boolean, false)
       AND (NOT ${multi} OR c.game_type <> 'bracket')
     GROUP BY c.game_type, c.sport`;
  if (multi) {
    contest.push(...await sql`
      SELECT c.game_type AS game, c.sport, count(*)::int AS entries, count(DISTINCT b.user_id)::int AS players
        FROM bracket_entries b JOIN contests c ON c.id = b.contest_id
       WHERE b.user_id = ANY(${ids}) AND b.submitted_at IS NOT NULL
       GROUP BY c.game_type, c.sport`);
  }
  const [daily] = await sql`
    SELECT count(*)::int AS entries, count(DISTINCT user_id)::int AS players
      FROM daily_board_runs
     WHERE user_id = ANY(${ids}) AND completed_at IS NOT NULL AND score IS NOT NULL AND NOT late_claim`;
  const rows = [...contest, ...(daily?.entries ? [{ game: 'daily', sport: 'all', entries: daily.entries, players: daily.players }] : [])];
  return shapeCrewGames(rows, open ?? await openGames({ now }).catch(pageCatch('leagues:openGames', { service: 'page', route: '/leagues' }, [])));
}

/** One game's tab, read: results for the crew's members in that (game, sport) only. */
export async function crewTab(league, members, { game, sport }, { now = new Date() } = {}) {
  const ids = members.map((m) => Number(m.userId));
  const lg = {
    starts_at: null, span: 'season', games: [game], gameRows: [{ game_type: game, sport }],
    pick_format: league.pick_format ?? 'regular', pick_format_prev: league.pick_format_prev ?? null, pick_format_from: league.pick_format_from ?? null,
  };
  const { results } = await loadLeagueResults(lg, ids, { now });
  return buildCrewTab({ members, results, game, sport });
}

/** Resolve ?game= against the switcher: a tab key, else the first (most active) game, else null. */
export function pickCrewGame(games = [], wanted = null) {
  return games.find((g) => g.tab === wanted) ?? games[0] ?? null;
}
