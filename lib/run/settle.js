// lib/run/settle.js - a roster scores every game its clubs play in the round.
//
// THE UNIT IS THE ROUND, NOT THE GAME. A Run slot is not a bet on one box
// score - it is a bet that this player's club goes deep, and the points are
// the SUM of every game that club plays in the round. A sweep is three games
// and a full series is five, which is the whole strategic question the game
// asks: a safe club that wins in three can be worth less than a coin-flip
// club that goes the distance.
//
// A SWEPT CLUB STOPS SCORING AND NOTHING IS ZEROED. The relay's own words, and
// the mock draws it: Judge's slot is marked OUT, and it keeps 7.0. Zeroing an
// eliminated club would punish a reader twice for one bad call and would make
// the board unreadable - a 0 would be indistinguishable from a player who
// never appeared.
//
// SETTLED PER GAME AT ITS FINAL; the ROUND settles when its last series is
// decided, which lib/mlb/series.js already answers.

import { sql } from '../db.js';
import { ROSTER_SIZE, DNF, rosterState } from './rules.js';
import { round1 } from '../mlb/fantasyPoints.js';
import { runSport, sportOf } from './sports.js';
import { readRoundLines, statsReady } from './lines.js';
import { isPlaceholderKickoff } from '../mlb/kickoffTbd.js';
import { storedVoid, closeVoidAll, isVoidAll } from '../settle/voidRule.js';
import { isFootballSport } from './footballScreens.js';
import { joinFirstOn, isEmptySix, settleLeagueSixes } from './leagueSixes.js';

/**
 * PURE. One roster against the round's box scores.
 *
 * @param lineup   { slot: { playerId, teamId } }
 * @param rows     readRoundLines(sport, ...) rows for the round, any club -
 *                 keyed by player_id (baseball's rows also carry bdl_player_id)
 * @param clubs    [{ teamId, abbr, alive, gamesPlayed }] - the round's state
 * @param opts.sport  'mlb' (default) | 'cfb' - picks the slots and the scorer
 */
export function scoreRoster(lineup = {}, rows = [], clubs = [], { sport = 'mlb' } = {}) {
  const spec = runSport(sport);
  const byPlayer = new Map();
  for (const r of rows) {
    const k = String(r.player_id ?? r.bdl_player_id);
    if (!byPlayer.has(k)) byPlayer.set(k, []);
    byPlayer.get(k).push(r);
  }
  const clubBy = new Map(clubs.map((c) => [String(c.teamId), c]));

  const slots = spec.slots.map((slot) => {
    const pick = lineup?.[slot] ?? null;
    if (!pick?.playerId) return { slot, state: 'empty', points: null, games: 0, line: null };
    const club = clubBy.get(String(pick.teamId)) ?? null;
    // NO BACKFILL. A pick scores the games that BEGIN at or after it was made
    // (pick.at, stamped by saveRunPick). A game already under way when he was
    // added is not his, however it went. A pick with no stamp predates the rule
    // and scores every game, as it always did.
    const since = pick.at ? new Date(pick.at).getTime() : NaN;
    const games = (byPlayer.get(String(pick.playerId)) ?? []).filter((g) => {
      if (!Number.isFinite(since)) return true;
      // A game still on the midnight-ET placeholder never began: a pick made
      // after that instant but before a real time posted still scores it.
      if (isPlaceholderKickoff(g.kickoff_at)) return true;
      const ko = new Date(g.kickoff_at ?? NaN).getTime();
      return Number.isFinite(ko) && ko >= since;
    });
    // EVERY GAME THE CLUB PLAYED, summed. A player who sat one out contributes
    // nothing for it and is not penalised for it.
    const points = games.length
      ? round1(games.reduce((a, g) => a + spec.scorer.lineScore(slot, g), 0))
      : (club && club.gamesPlayed > 0 ? 0 : null);
    return {
      slot,
      playerId: pick.playerId,
      teamId: pick.teamId,
      abbr: club?.abbr ?? null,
      // OUT IS A CLUB FACT, not a player one, and it does not touch the score.
      state: club && club.alive === false ? 'out' : games.length ? 'live' : 'pending',
      games: games.length,
      points,
      line: spec.scorer.lineText(slot, games),
      // WHERE THE NUMBER CAME FROM. College football's live lines are BDL's
      // (no fumbles); the card labels a slot "live" until every row is CFBD's.
      // The NFL has one table live and final, so its rows say 'nfl' and the
      // card reads liveness off the game, not the source.
      ...(sport === 'mlb' ? {} : {
        source: games.length
          ? (games.some((g) => g.source === 'bdl') ? 'bdl' : games.some((g) => g.source === 'nfl') ? 'nfl' : 'cfbd')
          : null,
      }),
    };
  });

  const total = round1(slots.reduce((a, s) => a + (s.points ?? 0), 0));
  return {
    slots, total,
    filled: slots.filter((s) => s.state !== 'empty').length,
    alive: slots.filter((s) => s.state !== 'empty' && s.state !== 'out').length,
    out: slots.filter((s) => s.state === 'out').length,
  };
}


/**
 * Every stat row for the round's games, read once, for the contest's sport
 * (lib/run/lines.js readRoundLines; baseball's SELECT moved there unchanged,
 * the kickoff riding with every row).
 */
export async function boxForRound(contest) {
  const ids = (contest.meta?.matchIds ?? []);
  if (!ids.length) return [];
  return readRoundLines(sportOf(contest), ids).catch(() => []);
}

/**
 * The round's clubs, with whether they are still alive and how many games
 * they have played - both derived from the series, never stored.
 */
export function clubStateFrom(series = [], boardClubs = []) {
  const byTeam = new Map();
  for (const s of series) {
    for (const t of s.teams) {
      const cur = byTeam.get(String(t.id)) ?? { teamId: t.id, abbr: t.abbreviation, gamesPlayed: 0, alive: true };
      cur.gamesPlayed += s.games.filter((g) => g.status === 'final').length;
      // ALIVE UNTIL THE SERIES IS DECIDED AGAINST YOU. An undecided series
      // leaves both clubs alive, which is what "2 going to game 3" means.
      if (s.winner != null && s.winner !== t.id) cur.alive = false;
      byTeam.set(String(t.id), cur);
    }
  }
  // A club on the board with no series row is still on the board - it keeps
  // its own entry rather than vanishing from a roster that named it.
  for (const c of boardClubs) {
    if (!byTeam.has(String(c.teamId))) {
      byTeam.set(String(c.teamId), { teamId: c.teamId, abbr: c.abbr, gamesPlayed: 0, alive: true });
    }
  }
  return [...byTeam.values()];
}

/**
 * Settle one round. THE GATE IS THE SERIES, NOT THE CLOCK: the round is done
 * when every series in it has a winner, which is exactly when no club in it
 * can play another game.
 */
/**
 * PURE. May this round settle? NOTHING DECIDED IS NOT EVERYTHING DECIDED.
 *
 * On 23 Sep settleDueRun read its rounds WITHOUT meta, so every preview round
 * looked like a real one with no `round`; seriesFor(null) is [], "no undecided
 * series" was true of an empty list, and all four preview rounds - three of
 * them days away - were marked settled at 06:00Z. An absent meta, an absent
 * round and an empty series list are each a refusal here, never a pass.
 */
export function settleGate({ meta, series = null, previewComplete = null, stats = null } = {}) {
  if (!meta || typeof meta !== 'object') return { ok: false, reason: 'no-meta' };
  // FOOTBALL SETTLES ON COMPLETE ROWS (lib/run/lines.js statsReady): CFBD's for
  // the CFP, the NFL's own box rows for the NFL. For the CFP a match
  // final on BDL's live lines is not yet scored - no fumbles. `stats` null is
  // a sport without the gate. Checked after the game gate below, so the
  // reason a reader sees is the earliest thing still missing.
  const statsWait = stats && stats.ok !== true
    ? { ok: false, reason: 'stats-pending', waitingOn: stats.missing ?? [] } : null;
  if (meta.preview === true) {
    // EVERY GAME VOID IS AN OUTAGE, not a round (lib/settle/voidRule.js).
    // ... and is CLOSED as void by settleRunRound (ruling sun-10 item 4).
    if (previewComplete?.reason === 'every game void') {
      return { ok: false, reason: 'every-game-void', void: previewComplete.void ?? [] };
    }
    if (previewComplete?.complete !== true) {
      return { ok: false, reason: 'games-pending', remaining: previewComplete?.remaining ?? null,
        ...(previewComplete?.waitingOn?.length ? { waitingOn: previewComplete.waitingOn } : {}) };
    }
    if (statsWait) return statsWait;
    return { ok: true, void: Array.isArray(previewComplete.void) ? previewComplete.void : [] };
  }
  if (!meta.round) return { ok: false, reason: 'no-round' };
  if (!Array.isArray(series) || !series.length) return { ok: false, reason: 'no-series' };
  const undecided = series.filter((s) => s.winner == null);
  if (undecided.length) {
    return { ok: false, reason: 'series-pending', remaining: undecided.length,
      waitingOn: undecided.map((s) => s.key) };
  }
  if (statsWait) return statsWait;
  return { ok: true };
}

export async function settleRunRound(contest, { now = new Date() } = {}) {
  const sport = sportOf(contest);
  const spec = runSport(sport);
  // THE ROW'S OWN META, read here if the caller did not bring it - the gate
  // below refuses without it, and a round nobody can settle is the safe side.
  // settles_at WITH IT: the void cutoff is settles_at + 48h, and a contest
  // without one never voids anything.
  if (contest.meta == null || contest.settles_at === undefined) {
    const [row] = await sql`SELECT meta, settles_at FROM contests WHERE id = ${contest.id}`;
    contest = { ...contest, meta: contest.meta ?? row?.meta ?? null,
      settles_at: contest.settles_at === undefined ? (row?.settles_at ?? null) : contest.settles_at };
  }
  const meta = contest.meta ?? null;
  contest = { ...contest, meta };
  const round = meta?.round ?? null;
  const preview = meta?.preview === true;

  let series = [];
  let previewComplete = null;
  if (preview) {
    // THE PREVIEW SETTLES ON THE DAY'S LAST FINAL. There are no series, so
    // "every series decided" has nothing to ask; "every match on this board
    // final" is the same gate in the vocabulary this round actually has, and
    // it is exactly the moment no club on the board can score again.
    const { previewRoundComplete } = await import('./preview.js');
    previewComplete = await previewRoundComplete(contest, { now });
  } else if (round) {
    const { runSeriesFor } = await import('./create.js');
    series = await runSeriesFor(round, contest.season_year, { sport });
  }
  // THE STATS GATE (football): asked only once the games themselves are done.
  let stats = null;
  if (spec.statsGate && (preview ? previewComplete?.complete === true : series.length && series.every((s) => s.winner != null))) {
    // A VOID GAME (a preview's abandoned one) has no rows to wait for.
    const void0 = new Set((previewComplete?.void ?? []).map(Number));
    stats = await statsReady(sport, (meta?.matchIds ?? []).filter((id) => !void0.has(Number(id))));
  }
  const gate = settleGate({ meta, series, previewComplete, stats });
  if (!gate.ok && gate.reason === 'every-game-void') {
    // CLOSED AS VOID (ruling sun-10 item 4): settled, meta.void_all, entries
    // untouched - no score, no rank, no DNF - and no settle push (the cron
    // sends one only for a result with settled: true and no voidAll).
    const { closed, void: ids } = await closeVoidAll(sql, contest.id, gate.void);
    return { contestId: contest.id, settled: false, voidAll: true, closed, void: ids, preview };
  }
  if (!gate.ok) return { contestId: contest.id, settled: false, preview, ...gate };

  // A VOID GAME'S ROWS NEVER SCORE (ruling sun-8 item 1). A game abandoned
  // part-way may carry a half-game of stat lines; its players score 0 for it.
  // Only a preview has a game gate, so only a preview can void.
  const voidIds = new Set((gate.void ?? []).map(Number));
  const rows = (await boxForRound(contest)).filter((r) => !voidIds.has(Number(r.match_id)));
  // A PREVIEW CLUB IS NEVER "OUT". Nobody is eliminated from a Tuesday, so
  // every club stays alive and no slot is marked out - clubStateFrom's own
  // fallback for a board club with no series row does exactly that.
  const clubs = clubStateFrom(series, contest.board ?? []);
  const entries = await sql`
    SELECT id, user_id, lineup FROM contest_entries WHERE contest_id = ${contest.id}`;
  // DNF IS DECIDED HERE, when the round is - per slot. A partial nine scores
  // what it scored and its empty slots are the DNF; only a nine with nothing
  // in it is a DNF round.
  let dnf = 0;
  const football = isFootballSport(sport);
  for (const e of entries) {
    // AN EMPTY FOOTBALL SIX IS NO ENTRY (join-first): the Sportsvyn "Yes" with no picks, or a six cleared to
    // nothing, is never settled - not a 0 on the board, not a place in a push. Baseball keeps its DNF.
    if (football && isEmptySix(e.lineup)) continue;
    const { state, dnfSlots } = rosterState(e.lineup ?? {}, { final: true, sport });
    const card = scoreRoster(e.lineup ?? {}, rows, clubs, { sport });
    const points = state === DNF ? 0 : card.total;
    if (state === DNF) dnf += 1;
    await sql`
      UPDATE contest_entries
         SET score = ${points}, base_score = ${points},
             meta = COALESCE(meta, '{}'::jsonb) || ${JSON.stringify({
    run: { state, filled: card.filled, dnfSlots, out: card.out, raw: card.total, preview },
  })}::jsonb,
             locked_at = COALESCE(locked_at, now()), updated_at = now()
       WHERE id = ${e.id}`;
  }
  // A LEAGUE'S OWN SIXES (join-first, migration 162) score here with the same scorer; a linked one is the
  // Sportsvyn six scored above. Only once 162 is on this database.
  if (football && await joinFirstOn(sport)) {
    await settleLeagueSixes(contest, (lineup) => {
      const { state, dnfSlots } = rosterState(lineup, { final: true, sport });
      const card = scoreRoster(lineup, rows, clubs, { sport });
      return { points: state === DNF ? 0 : card.total, run: { state, filled: card.filled, dnfSlots, out: card.out, raw: card.total, preview } };
    });
  }
  // THE VOID LIST IS STORED WITH THE ROUND and never un-voided. meta is an
  // object here (the gate refused anything else), so `||` replaces only the
  // top-level 'void' key; the list is unioned with any already stored.
  const voidList = [...new Set([...storedVoid(contest), ...voidIds])].sort((a, b) => a - b);
  await sql`
    UPDATE contests SET settled = true, settled_at = now(),
           meta = CASE WHEN ${voidList.length > 0}
                            AND jsonb_typeof(COALESCE(meta, '{}'::jsonb)) = 'object'
                       THEN COALESCE(meta, '{}'::jsonb)
                            || jsonb_build_object('void', ${JSON.stringify(voidList)}::jsonb)
                       ELSE meta END
     WHERE id = ${contest.id} AND NOT settled`;
  return { contestId: contest.id, settled: true, entries: entries.length, dnf, round, sport,
    ...(voidList.length ? { void: voidList } : {}) };
}

/** Every due Run round, for one sport. */
export async function settleDueRun({ now = new Date(), sport = 'mlb' } = {}) {
  const due = await sql`
    SELECT id, sport, board, meta, week, puzzle_date, season_year, settles_at FROM contests
     WHERE game_type = 'run' AND sport = ${sport} AND NOT settled
       AND opens_at <= ${new Date(now).toISOString()}
     ORDER BY week ASC`;
  const out = [];
  for (const c of due) {
    try { out.push(await settleRunRound(c, { now })); }
    catch (err) { out.push({ contestId: c.id, error: String(err?.message ?? err) }); }
  }
  return { due: due.length, results: out };
}

/**
 * The tournament total: the sum of a reader's settled rounds. A DNF round is 0.
 * A PREVIEW ROUND IS NOT IN IT (meta.preview / preview: true): it settles and
 * ranks on its own board and never counts toward the real tournament's sum.
 */
export function runTotal(rounds = [], { sport = 'mlb' } = {}) {
  const counted = rounds.filter((r) => r.settled
    // AN ALL-VOID CLOSE IS NOT A PLAYED OR MISSED ROUND (ruling sun-10 item 4).
    && !(r.voidAll === true || r.meta?.void_all === true)
    && !(r.preview === true || r.meta?.preview === true));
  return {
    total: round1(counted.reduce((a, r) => a + (r.state === DNF ? 0 : (Number(r.points) || 0)), 0)),
    rounds: counted.length,
    dnf: counted.filter((r) => r.state === DNF).length,
    of: sport === 'mlb' ? ROSTER_SIZE : runSport(sport).rosterSize,
  };
}
