// lib/run/cfp.js - The Run · CFP, the screens' DB half. Every read a CFP page
// makes that the engine does not already own; the rules themselves are
// lib/run/cfpView.js (pure) and lib/run/* (the engine).
//
// THE NFL PLAYOFFS ARE THE SAME SCREENS (run-nfl-1): every read takes `sport`
// ('cfb' by default) or reads it off the contest it is handed, so /run/nfl is
// this file asked about sport 'nfl'.
//
//   cfpContext(userId, { now })        the round, who is reading, may they see / enter
//   cfpStripFor(contest, { tz })       the four rounds with their real dates
//   burnedList(userId, contest, ...)   "Burned so far" with names
//   cfpLive(contest, { viewerId, memberIds, now })   the live round, masked
//   cfpPlayerCard(playerId, season)    the pool builder's playerCardFor, when it exists

import { sql } from '../db.js';
import { currentRunRound, settledRounds, runSeriesFor } from './create.js';
import { usedPlayers, roundMatches, roundGames } from './pool.js';
import { boxForRound, clubStateFrom } from './settle.js';
import { runSport, sportOf } from './sports.js';
import { previewSetOf } from './previewSet.js';
import { isPracticeRound, practiceShort } from './practice.js';
import { isFootballSport } from './footballScreens.js';
import { isRunPreview, runBoardOf } from './entry.js';
import { playerCardFor } from './footballPool.js';
import { statusFor } from './status.js';
import { CFP_SPORT, cfpAccess, roundStrip, previewStrip, liveRowsFrom, cfpShort } from './cfpView.js';
import { roundKeyOf } from './lineupView.js';
import { joinFirstOn, carryOnce, leagueRoundSixes, isEmptySix } from './leagueSixes.js';


/** The reader's house flag, false when signed out or unknown. */
async function isHouseUser(userId) {
  if (userId == null) return false;
  const [u] = await sql`SELECT is_house FROM users WHERE id = ${Number(userId)}`.catch(() => []);
  return u?.is_house === true;
}

/**
 * THE ONE GATE READ every CFP page and action starts with. Fail closed: a read
 * that throws is no round and no access.
 */
export async function cfpContext(userId = null, { now = new Date(), env = process.env, sport = CFP_SPORT } = {}) {
  const contest = await currentRunRound({ now, sport }).catch(() => null);
  const isHouse = await isHouseUser(userId).catch(() => false);
  const access = cfpAccess({ env, userId, isHouse, contest, sport });
  return { contest, access, isHouse, season: contest?.season_year ?? null, sport };
}

/**
 * THE CLUB A BYE / OUT REFUSAL NAMES: { team, pickRound } for the sentence (lib/run/cfpView.js namedClubLine), or {}
 * for any other refusal. The display name is the club's own (short name, else name, else abbreviation).
 */
export async function clubRefusalContext(contestId, teamId, reason) {
  if (reason !== 'club_has_bye' && reason !== 'club_not_alive') return {};
  const [r] = await sql`
    SELECT c.meta->>'round' AS round, COALESCE(t.short_name, t.name, t.abbreviation) AS team
      FROM contests c LEFT JOIN teams t ON t.id = ${Number(teamId)}
     WHERE c.id = ${Number(contestId)}`.catch((e) => { console.error('[run cfp] refusal club', e?.message); return []; });
  return r?.team ? { team: r.team, pickRound: r.round ?? null } : {};
}

/**
 * The gate for an action that names its contest: the contest must be a football
 * Run round (the CFP or the NFL), and the reader must be let in on it by THAT
 * sport's flag. The answer carries the sport, so the action words its refusals
 * in the right sport's voice.
 */
export async function cfpEntryAllowed(userId, contestId, { env = process.env } = {}) {
  const [c] = await sql`
    SELECT id, sport, meta FROM contests WHERE id = ${Number(contestId)} AND game_type = 'run' LIMIT 1`.catch(() => []);
  if (!c || !isFootballSport(c.sport)) return { ok: false, reason: 'no_board' };
  const isHouse = await isHouseUser(userId).catch(() => false);
  const a = cfpAccess({ env, userId, isHouse, contest: c });
  return a.enter ? { ok: true, sport: c.sport } : { ok: false, reason: 'closed', sport: c.sport };
}

/**
 * THE STRIP'S DATES COME FROM THE GAMES when the bracket has staged them
 * (matches.stage, league cfb, the season) and fall back to the published
 * calendar otherwise.
 */
export async function cfpStripFor(contest, { season = null, tz, sport = null } = {}) {
  const sp = sport ?? (contest ? sportOf(contest) : CFP_SPORT);
  const SPEC = runSport(sp);
  const yr = contest?.season_year ?? season;
  if (isRunPreview(contest) && isFootballSport(sp) && yr != null) {
    const runs = await sql`
      SELECT c.id, c.settled, c.meta->>'label' AS label, (c.meta->>'roundIndex')::int AS round_index,
             ARRAY(SELECT m.kickoff_at FROM matches m
                    WHERE m.id = ANY(SELECT jsonb_array_elements_text(COALESCE(c.meta->'matchIds','[]'::jsonb))::int)) AS kickoffs
        FROM contests c
       WHERE c.game_type = 'run' AND c.sport = ${sp} AND c.season_year = ${yr}
         AND COALESCE((c.meta->>'preview')::boolean, false)
         AND COALESCE(c.meta->>'preview_set', '') = ${previewSetOf(contest)}
       ORDER BY round_index ASC NULLS LAST, c.id ASC`;   // a throw reaches the page's own catch
    const strip = previewStrip(runs.map((r) => ({ id: r.id, roundIndex: r.round_index, label: r.label, settled: r.settled, kickoffs: r.kickoffs ?? [] })),
      { currentId: contest.id, practice: isPracticeRound(contest), ...(tz ? { tz } : {}) });
    if (strip) return strip;
  }
  const [rows, done] = yr == null ? [[], []] : await Promise.all([
    sql`
      SELECT m.stage, m.kickoff_at FROM matches m JOIN leagues l ON l.id = m.league_id
       WHERE l.slug = ${SPEC.league} AND m.season_year = ${yr} AND m.stage = ANY(${[...SPEC.rounds]})`.catch(() => []),
    settledRounds(yr, { sport: sp }).catch(() => []),
  ]);
  const kickoffsByRound = {};
  for (const r of rows) (kickoffsByRound[r.stage] ??= []).push(r.kickoff_at);
  // A ROUND'S OWN CONTEST names its games even before matches.stage is read
  // back (a preview round is staged by id, not by stage).
  if (contest?.meta?.round && !kickoffsByRound[contest.meta.round]?.length) {
    const own = await roundMatches(contest).catch(() => []);
    if (own.length) kickoffsByRound[contest.meta.round] = own.map((m) => m.kickoff_at);
  }
  return roundStrip({ current: runBoardOf(contest).round ?? null, done, kickoffsByRound, sport: sp, ...(tz ? { tz } : {}) });
}

/**
 * "BURNED SO FAR": the burn map (usedPlayers, the engine's) with each
 * player's name off the earlier lineup that spent him.
 */
export async function burnedList(userId, contest, { now = new Date(), leagueId = null } = {}) {
  if (userId == null || !contest) return [];
  // leagueId: AN OWN LEAGUE SIX's burned list (join-first) - its own rounds; a linked one passes null (Sportsvyn's).
  const used = await usedPlayers(Number(userId), contest.season_year, {
    excludeContestId: contest.id, preview: isRunPreview(contest), previewSet: previewSetOf(contest), sport: sportOf(contest), now, ...(leagueId != null ? { leagueId } : {}),
  }).catch(() => new Map());
  if (!used.size) return [];
  const rows = await sql`
    SELECT e.lineup FROM contest_entries e JOIN contests c ON c.id = e.contest_id
     WHERE e.user_id = ${Number(userId)} AND c.game_type = 'run' AND c.sport = ${sportOf(contest)}
       AND c.season_year = ${contest.season_year}`.catch(() => []);
  if (leagueId != null) {
    rows.push(...await sql`
      SELECT s.lineup FROM run_league_sixes s JOIN contests c ON c.id = s.contest_id
       WHERE s.user_id = ${Number(userId)} AND s.league_id = ${Number(leagueId)} AND c.game_type = 'run'
         AND c.sport = ${sportOf(contest)} AND c.season_year = ${contest.season_year}`.catch((e) => { console.error('[run burned] league rows', e?.message); return []; }));
  }
  const names = new Map();
  for (const r of rows) for (const p of Object.values(r.lineup ?? {})) if (p?.playerId) names.set(String(p.playerId), p);
  return [...used].map(([playerId, round]) => ({
    playerId, round, name: names.get(playerId)?.name ?? 'Player', team: names.get(playerId)?.team ?? null,
  }));
}

/**
 * THE ROUNDS THAT EXIST (opened) for a sport + season, one contest each, in round order, for the
 * Live screen's round switcher: [{ round, short, contest }]. A preview run is its own set.
 */
export async function openRoundContests(season, { sport = CFP_SPORT, preview = false, previewSet = '', now = new Date() } = {}) {
  if (season == null) return [];
  const iso = new Date(now).toISOString();
  const rows = await sql`
    SELECT id, sport, season_year, week, puzzle_date, board, meta, opens_at, locks_at, settled, settled_at
      FROM contests
     WHERE game_type = 'run' AND sport = ${sport} AND season_year = ${season}
       AND COALESCE((meta->>'preview')::boolean, false) = ${preview} AND opens_at <= ${iso}
       AND COALESCE(meta->>'preview_set', '') = ${String(previewSet ?? '')}
     ORDER BY COALESCE(week, (meta->>'roundIndex')::int) ASC NULLS LAST, id ASC`.catch((e) => { console.error('[run lineups] open rounds', e?.message); return []; });
  const seen = new Set();
  const out = [];
  for (const c of rows) {
    const round = roundKeyOf(c, sport);
    if (!round || seen.has(round)) continue;
    seen.add(round);
    out.push({ round, short: preview && c.meta?.label ? (isPracticeRound(c) ? practiceShort(c.meta.label) : String(c.meta.label).replace(/^TEST\s+/i, '')) : cfpShort(round, sport), contest: c });
  }
  return out;
}

/**
 * THE LIVE ROUND, every entry (or a league's), scored and MASKED by
 * cfpView.liveRowsFrom - the only shape that leaves this function.
 */
export async function cfpLive(contest, { viewerId = null, memberIds = null, now = new Date(), leagueId = null } = {}) {
  if (!contest) return { rows: [], anyLive: false };
  const board = runBoardOf(contest);
  // JOIN-FIRST: a league's live round is its own sixes (linked = the Sportsvyn six), not its members' Sportsvyn sixes.
  const leagueMode = leagueId != null && await joinFirstOn(sportOf(contest));
  if (leagueMode) await carryOnce(contest);
  const read = leagueMode ? await leagueRoundSixes(contest.id, leagueId) : memberIds != null
    ? await sql`
      SELECT e.user_id, e.lineup, COALESCE(e.submitted_at, e.created_at) AS submitted_at, u.handle, u.name, u.is_house
        FROM contest_entries e LEFT JOIN users u ON u.id = e.user_id
       WHERE e.contest_id = ${contest.id} AND e.user_id = ANY(${memberIds})`
    : await sql`
      SELECT e.user_id, e.lineup, COALESCE(e.submitted_at, e.created_at) AS submitted_at, u.handle, u.name, u.is_house
        FROM contest_entries e LEFT JOIN users u ON u.id = e.user_id
       WHERE e.contest_id = ${contest.id}`;
  // AN EMPTY SIX IS NO ENTRY (the Sportsvyn "Yes" with no picks): not a row, not a place.
  const entries = read.filter((e) => !isEmptySix(e.lineup));
  const [rows, matchRows, series] = await Promise.all([
    boxForRound(contest),
    roundMatches(contest).catch(() => []),
    runSeriesFor(board.round, contest.season_year, { sport: sportOf(contest) }).catch(() => []),
  ]);
  const games = roundGames(matchRows);
  const clubs = clubStateFrom(series, board.clubs ?? []);
  const live = liveRowsFrom({
    entries: entries.map((e) => ({
      userId: e.user_id, handle: e.handle ?? e.name ?? 'player', house: e.is_house === true,
      lineup: e.lineup ?? {}, submittedAt: e.submitted_at,
    })),
    rows, games, clubs, viewerId, now, sport: sportOf(contest),
  });
  return { rows: live, anyLive: games.some((g) => g.status === 'live') };
}

/**
 * THE PLAYER CARD: the pool builder's playerCardFor (season tiles, last five)
 * plus the status row's updated time, which the card prints.
 */
export async function cfpPlayerCard(playerId, season, sport = CFP_SPORT) {
  const [card, st] = await Promise.all([
    playerCardFor(sport, playerId, season).catch(() => null),
    statusFor(sport, [playerId]).catch(() => new Map()),
  ]);
  return { card, statusAt: st.get(String(playerId))?.updatedAt ?? null };
}
