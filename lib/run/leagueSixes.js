// lib/run/leagueSixes.js - JOIN-FIRST, THE RUN (football): one six per CONTEST per round. DB.
//
// THE MODEL (migration 162, docs/reports/2026-12-08-run-join-first-mapping.md):
//   * THE SPORTSVYN SIX is contest_entries (round, user) - unchanged. A reader is IN THE SPORTSVYN CONTEST for a
//     season once they have any row there for (sport, season, preview); an EMPTY row is the "Yes" opt-in with no
//     picks yet, and it is never ranked, settled, nor counted as a six anywhere (isEmptySix).
//   * EVERY LEAGUE ENTRY ALSO COUNTS IN THE SPORTSVYN CONTEST (14 Dec): entering a league makes the empty Sportsvyn row
//     when there is none, and the league six defaults to linked.
//   * A LEAGUE's six is a run_league_sixes row (round, user, league): linked = a pointer at the Sportsvyn six,
//     unlinked = its own lineup. No row (or a left_at row) = not in that league's contest this round. Crews too.
//   * ROUNDS CARRY FORWARD: the first touch of a new round copies each (user, league) entry from the latest earlier
//     round of the same tournament - linked stays linked, an own six starts empty. A left row is not carried.
//
// GAP-SAFE: until 162 is on THIS database (sixesOn), nothing here is called and every path is today's
// (contest_entries, league boards filtered to members). The probe is Part A's (lib/bracketGame/tables.js).

import { sql } from '../db.js';
import { leagueSixesPresent, joinFirstOn, isEmptySix } from './joinFirstProbe.js';
import { isFootballSport } from './footballScreens.js';
import { runSport, sportOf } from './sports.js';
import { previewSetOf } from './previewSet.js';
import { clubStarted, nextClubLock } from './rules.js';
import { roundMatches, roundGames } from './pool.js';

export { leagueSixesPresent, joinFirstOn, isEmptySix };

const previewOf = (c) => c?.meta?.preview === true;
const roundIndexOf = (c) => Number(c?.week ?? c?.meta?.roundIndex) || 0;

/** In the Sportsvyn contest this season: any contest_entries row for (sport, season, preview). */
export async function inSportsvyn(userId, contest) {
  if (userId == null || !contest) return false;
  const [r] = await sql`
    SELECT EXISTS (
      SELECT 1 FROM contest_entries e JOIN contests c ON c.id = e.contest_id
       WHERE e.user_id = ${Number(userId)} AND c.game_type = 'run' AND c.sport = ${sportOf(contest)}
         AND c.season_year = ${contest.season_year}
         AND COALESCE((c.meta->>'preview')::boolean, false) = ${previewOf(contest)}
         AND COALESCE(c.meta->>'preview_set', '') = ${previewSetOf(contest)}) AS ok`;
  return r?.ok === true;
}

/**
 * Carry every (user, league) entry of the latest earlier round of this tournament into `contest` (one user, or
 * everyone when userId is null). Linked stays linked; an own six starts empty. Left rows and members who are no
 * longer in the league are not carried. Idempotent (ON CONFLICT DO NOTHING); one INSERT.
 */
export async function carryForward(contest, userId = null) {
  if (!contest) return 0;
  const idx = roundIndexOf(contest);
  const made = await sql`
    INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked)
    SELECT ${contest.id}, p.user_id, p.league_id, p.linked FROM (
      SELECT DISTINCT ON (s.user_id, s.league_id) s.user_id, s.league_id, s.linked, s.left_at
        FROM run_league_sixes s
        JOIN contests c ON c.id = s.contest_id
       WHERE c.game_type = 'run' AND c.sport = ${sportOf(contest)} AND c.season_year = ${contest.season_year}
         AND COALESCE((c.meta->>'preview')::boolean, false) = ${previewOf(contest)}
         AND COALESCE(c.meta->>'preview_set', '') = ${previewSetOf(contest)}
         AND c.id <> ${contest.id}
         AND COALESCE(c.week, (c.meta->>'roundIndex')::int) < ${idx}
         AND (${userId == null ? null : Number(userId)}::int IS NULL OR s.user_id = ${userId == null ? null : Number(userId)}::int)
       ORDER BY s.user_id, s.league_id, COALESCE(c.week, (c.meta->>'roundIndex')::int) DESC, c.id DESC) p
     WHERE p.left_at IS NULL
       AND EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = p.league_id AND m.user_id = p.user_id)
    ON CONFLICT DO NOTHING
    RETURNING id`;
  return made.length;
}

const carried = new Set();
/** READS: carry once per round per process (writes and settle call carryForward themselves). */
export async function carryOnce(contest) {
  if (!contest || carried.has(Number(contest.id))) return;
  await carryForward(contest);
  carried.add(Number(contest.id));
}
export function forgetCarry() { carried.clear(); }

/** The reader's entry in one league this round (after carrying), or null: { id, linked, lineup, submittedAt, score, meta }. */
export async function leagueEntry(userId, contest, leagueId) {
  if (userId == null || !contest || leagueId == null) return null;
  await carryForward(contest, userId);
  const [r] = await sql`
    SELECT id, linked, lineup, submitted_at, score, meta FROM run_league_sixes
     WHERE contest_id = ${contest.id} AND user_id = ${Number(userId)} AND league_id = ${Number(leagueId)} AND left_at IS NULL`;
  return r ? { id: r.id, linked: r.linked === true, lineup: r.lineup ?? {}, submittedAt: r.submitted_at, score: r.score == null ? null : Number(r.score), meta: r.meta ?? {} } : null;
}

/** The reader's league entries this round: Map leagueId -> { linked, filled }. */
export async function myLeagueEntries(userId, contest) {
  const out = new Map();
  if (userId == null || !contest) return out;
  await carryForward(contest, userId);
  const rows = await sql`
    SELECT s.league_id, s.linked, CASE WHEN s.linked THEN COALESCE(e.lineup, '{}'::jsonb) ELSE s.lineup END AS lineup
      FROM run_league_sixes s
      LEFT JOIN contest_entries e ON e.contest_id = s.contest_id AND e.user_id = s.user_id
     WHERE s.contest_id = ${contest.id} AND s.user_id = ${Number(userId)} AND s.left_at IS NULL`;
  for (const r of rows) out.set(Number(r.league_id), { linked: r.linked === true, filled: Object.values(r.lineup ?? {}).filter((p) => p?.playerId != null).length });
  return out;
}

/** Is this a league of the reader's that belongs on this Run's boards (member; a crew, or a league that plays it)? */
async function runLeagueOf(userId, leagueId, sport) {
  const { leaguesForBoard } = await import('../leagues/boardScope.js');
  const leagues = await leaguesForBoard(Number(userId), 'run', sport);
  return leagues.find((l) => Number(l.id) === Number(leagueId)) ?? null;
}

/** The round's clubs that have started, read the way the door reads them. */
export async function startedTest(contest, now) {
  const games = roundGames(await roundMatches(contest).catch((e) => { console.error('[run join-first] round matches', e?.message); return []; }));
  return { games, started: (teamId) => teamId != null && clubStarted(teamId, now, { games }) };
}

/** May a reader join / change contests on this round now? null, or the refusal key. */
export async function roundRefusal(contest, now, games) {
  if (!contest) return 'no_board';
  if (contest.settled) return 'settled';
  if (new Date(contest.opens_at).getTime() > new Date(now).getTime()) return 'not_open';
  const board = { ...(contest.meta ?? {}), clubs: contest.board ?? [] };
  if (!nextClubLock(board, now, { games })) return 'round_locked';
  return null;
}

/** May a reader still enter this round (the league board's "Add your six" line)? */
export async function roundJoinable(contestId, { now = new Date() } = {}) {
  const contest = await readContest(contestId);
  if (!contest) return false;
  const { games } = await startedTest(contest, now);
  return (await roundRefusal(contest, now, games)) == null;
}

async function readContest(contestId) {
  const [c] = await sql`
    SELECT id, sport, board, meta, week, settled, opens_at, season_year FROM contests
     WHERE id = ${Number(contestId)} AND game_type = 'run' LIMIT 1`;
  return c ?? null;
}

/** Into the Sportsvyn contest: an EMPTY Sportsvyn row for this round, when there is none (every league entry does this). */
export async function enterSportsvyn(userId, contestId, { now = new Date() } = {}) {
  const contest = await readContest(contestId);
  const { games } = contest ? await startedTest(contest, now) : { games: [] };
  const no = await roundRefusal(contest, now, games);
  if (no) return { ok: false, reason: no };
  await sql`
    INSERT INTO contest_entries (contest_id, user_id, lineup) VALUES (${contest.id}, ${Number(userId)}, '{}'::jsonb)
    ON CONFLICT (contest_id, user_id) DO NOTHING`;
  return { ok: true };
}

/**
 * JOIN A LEAGUE'S CONTEST (the Join step, Manage contests, the first-six crew sheet).
 * EVERY LEAGUE ENTRY ALSO COUNTS IN THE SPORTSVYN CONTEST (Derik, 14 Dec, reversing the 7 Dec opt-in): the join
 * makes sure the reader has a Sportsvyn six for the round (an EMPTY one when they have none: the league six
 * becomes the Sportsvyn six) and the league six DEFAULTS to linked = "Same six as my Sportsvyn contest".
 * linked = false = "Pick a different six" (its own six and its own burned list, starting empty).
 * A Sportsvyn six that cannot be made (the round is locked) is refused quietly: the league six is its own, league-only.
 */
export async function enterLeague(userId, contestId, leagueId, { linked = true, now = new Date() } = {}) {
  const contest = await readContest(contestId);
  if (!contest || !isFootballSport(contest.sport)) return { ok: false, reason: 'no_board' };
  if (!(await runLeagueOf(userId, leagueId, contest.sport))) return { ok: false, reason: 'not_member' };
  const { games } = await startedTest(contest, now);
  const no = await roundRefusal(contest, now, games);
  if (no) return { ok: false, reason: no };
  const sv = await enterSportsvyn(userId, contest.id, { now });
  const asLinked = linked !== false && sv.ok === true && (await inSportsvyn(userId, contest));
  await carryForward(contest, userId);
  const [r] = await sql`
    INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked)
    VALUES (${contest.id}, ${Number(userId)}, ${Number(leagueId)}, ${asLinked})
    ON CONFLICT (contest_id, user_id, league_id) DO UPDATE
       SET linked = EXCLUDED.linked, lineup = '{}'::jsonb, submitted_at = NULL, score = NULL, left_at = NULL, updated_at = now()
     WHERE run_league_sixes.left_at IS NOT NULL
    RETURNING id`;
  return r ? { ok: true, linked: asLinked, sportsvyn: sv.ok === true } : { ok: true, already: true };
}

/** PURE. The slots whose club has started and whose pick differs between two sixes (a relink must not move them). */
export function sealedDiffs(a = {}, b = {}, started, slots = []) {
  return slots.filter((s) => {
    const pa = a?.[s]; const pb = b?.[s];
    const sealed = started(pa?.teamId) || started(pb?.teamId);
    return sealed && String(pa?.playerId ?? '') !== String(pb?.playerId ?? '');
  });
}

/**
 * THE SWITCH, "Same six as my Sportsvyn contest".
 *   OFF (unlink): one UPDATE - the league row takes a COPY of the Sportsvyn six as it is now. Locked slots come
 *     across identical (sealed in both); earlier rounds stay linked rows, i.e. frozen Sportsvyn sixes, so the
 *     burn list at that moment IS the Sportsvyn one, and the two diverge from here.
 *   ON (relink): only while every slot whose club has started is the same in both sixes ('game_started' else);
 *     the league row drops its own lineup and points at the Sportsvyn six again.
 */
export async function setLinked(userId, contestId, leagueId, linked, { now = new Date() } = {}) {
  const contest = await readContest(contestId);
  if (!contest || !isFootballSport(contest.sport)) return { ok: false, reason: 'no_board' };
  if (contest.settled) return { ok: false, reason: 'settled' };
  const row = await leagueEntry(userId, contest, leagueId);
  if (!row) return { ok: false, reason: 'not_entered' };
  if (row.linked === (linked === true)) return { ok: true, linked: row.linked };
  if (!(await inSportsvyn(userId, contest))) {
    // Every league entry counts in the Sportsvyn contest: a reader with no Sportsvyn six gets an empty one.
    const made = await enterSportsvyn(userId, contest.id, { now });
    if (!made.ok) return made;
  }
  const [sv] = await sql`SELECT lineup, submitted_at FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(userId)}`;
  if (linked) {
    const { started } = await startedTest(contest, now);
    if (sealedDiffs(row.lineup, sv?.lineup ?? {}, started, runSport(contest.sport).slots).length) return { ok: false, reason: 'game_started' };
    await sql`
      UPDATE run_league_sixes SET linked = true, lineup = '{}'::jsonb, submitted_at = NULL, updated_at = now()
       WHERE id = ${row.id}`;
  } else {
    await sql`
      UPDATE run_league_sixes SET linked = false, lineup = ${JSON.stringify(sv?.lineup ?? {})}::jsonb,
             submitted_at = ${sv?.submitted_at ?? null}, updated_at = now()
       WHERE id = ${row.id}`;
  }
  return { ok: true, linked: linked === true };
}

/** Take a league out of this round (Manage contests): refused once a pick in its six has kicked off. */
export async function leaveLeagueRound(userId, contestId, leagueId, { now = new Date() } = {}) {
  const contest = await readContest(contestId);
  if (!contest || !isFootballSport(contest.sport)) return { ok: false, reason: 'no_board' };
  if (contest.settled) return { ok: false, reason: 'settled' };
  const row = await leagueEntry(userId, contest, leagueId);
  if (!row) return { ok: true, already: true };
  let six = row.lineup;
  if (row.linked) {
    const [sv] = await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(userId)}`;
    six = sv?.lineup ?? {};
  }
  const { started } = await startedTest(contest, now);
  if (Object.values(six ?? {}).some((p) => p?.playerId != null && started(p.teamId))) return { ok: false, reason: 'game_started' };
  await sql`UPDATE run_league_sixes SET left_at = now(), lineup = '{}'::jsonb, submitted_at = NULL, updated_at = now() WHERE id = ${row.id}`;
  return { ok: true };
}

/** Write one slot of an OWN league six (the rules were checked by the caller, lib/run/entry.js). */
export async function writeLeagueSlot(rowId, slot, pick, at) {
  const patch = JSON.stringify({ [slot]: pick });
  await sql`
    UPDATE run_league_sixes SET lineup = lineup || ${patch}::jsonb, submitted_at = ${at}::timestamptz, updated_at = now()
     WHERE id = ${Number(rowId)}`;
}

export async function clearLeagueSlot(rowId, slot, at) {
  await sql`
    UPDATE run_league_sixes SET lineup = lineup - ${slot}, submitted_at = ${at}::timestamptz, updated_at = now()
     WHERE id = ${Number(rowId)}`;
}

/**
 * A league's sixes for one round, as the board and the live screen read them: Map userId -> { lineup, submittedAt }.
 * Linked = the Sportsvyn six; own = its lineup. Never the house; never a left or an empty six.
 */
export async function leagueRoundSixes(contestId, leagueId) {
  const rows = await sql`
    SELECT s.user_id, CASE WHEN s.linked THEN COALESCE(e.lineup, '{}'::jsonb) ELSE s.lineup END AS lineup,
           COALESCE(CASE WHEN s.linked THEN e.submitted_at ELSE s.submitted_at END, s.created_at) AS submitted_at,
           u.handle, u.name, u.is_house
      FROM run_league_sixes s
      LEFT JOIN contest_entries e ON e.contest_id = s.contest_id AND e.user_id = s.user_id
      LEFT JOIN users u ON u.id = s.user_id
     WHERE s.contest_id = ${Number(contestId)} AND s.league_id = ${Number(leagueId)} AND s.left_at IS NULL
       AND u.is_house IS NOT TRUE`;
  return rows.filter((r) => !isEmptySix(r.lineup));
}

/** SETTLE: score every OWN league six of the round with the Sportsvyn six's scorer. Linked rows read contest_entries. */
export async function settleLeagueSixes(contest, scoreOne) {
  await carryForward(contest);
  const rows = await sql`
    SELECT id, lineup FROM run_league_sixes
     WHERE contest_id = ${contest.id} AND NOT linked AND left_at IS NULL`;
  let n = 0;
  for (const r of rows) {
    if (isEmptySix(r.lineup)) continue;            // an own six never picked is no entry: not ranked, not a 0
    const { points, run } = scoreOne(r.lineup ?? {});
    await sql`
      UPDATE run_league_sixes SET score = ${points},
             meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('run', ${JSON.stringify(run)}::jsonb), updated_at = now()
       WHERE id = ${r.id}`;
    n += 1;
  }
  return n;
}
