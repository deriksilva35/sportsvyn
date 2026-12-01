// lib/football/nflBracket.js - the NFL playoff bracket: which round a game
// belongs to, and whether the seeds we hold agree with the games. PURE
// (run-nfl-1; the NFL twin of lib/football/bracket.js).
//
// THE PROVIDER'S WEEK IS THE ROUND. BDL lists every NFL postseason game with
// season_phase 'POST' and a `week`, and lib/gridiron/sync.js keeps it on
// matches.week. Measured on DEV, 2005-2025: week 1 = Wild Card (4 games to 2019,
// 6 from 2020), 2 = Divisional (4), 3 = Conference (2), and the Super Bowl is
// week 5 (week 4 in 2005; the Pro Bowl is never listed). So, unlike the CFP,
// no round needs the seeds to be placed:
//
//   week 1 / 2 / 3        wild_card / divisional / conference
//   the LAST week, >= 4   super_bowl
//   an earlier week >= 4  not the bracket (a Pro Bowl would sit here) - SKIPPED,
//                         never staged, never an alert
//   no week               UNPLACED, never guessed
//
// THE SEEDS ARE A SECOND OPINION, NOT THE SOURCE. They come from
// team_records.playoff_seed (lib/standings/nfl.js, BDL's standings, written
// hourly): 1-7 per conference. They decide only who is on a first-round bye
// (the 1 seed in each conference) and what the board prints beside a club, so
// a disagreement is reported (seedProblems) and HOLDS the opening of a Run
// round - it never changes a stage. The bracket's own arithmetic is the check:
// the Wild Card is 2v7, 3v6, 4v5 inside one conference with the better seed
// hosting, and a 1 seed is never in it.

/** The four rounds, in bracket order. matches.stage values AND Run round keys. */
export const NFL_STAGES = Object.freeze(['wild_card', 'divisional', 'conference', 'super_bowl']);
export const NFL_GAMES_IN_STAGE = Object.freeze({ wild_card: 6, divisional: 4, conference: 2, super_bowl: 1 });
export const NFL_STAGE_LABEL = Object.freeze({
  wild_card: 'Wild Card', divisional: 'Divisional', conference: 'Conference Championship', super_bowl: 'Super Bowl LXI',
});
export const isNflStage = (s) => NFL_STAGES.includes(s);

const WEEK_STAGE = Object.freeze({ 1: 'wild_card', 2: 'divisional', 3: 'conference' });

/** The season's Super Bowl week: the last postseason week at or past 4, else null. */
export function superBowlWeek(weeks = []) {
  const late = (weeks ?? []).map((w) => (w == null || w === '' ? NaN : Number(w))).filter((w) => Number.isInteger(w) && w >= 4);
  return late.length ? Math.max(...late) : null;
}

/** One game's round from its week, given the season's Super Bowl week. null when it is not the bracket. */
export function stageFromWeek(week, { sbWeek = null } = {}) {
  const w = week == null || week === '' ? NaN : Number(week);
  if (!Number.isInteger(w)) return null;
  if (WEEK_STAGE[w]) return WEEK_STAGE[w];
  return sbWeek != null && w === sbWeek ? 'super_bowl' : null;
}

// The Wild Card arithmetic: the pairs that meet, host first.
const WC_PAIRS = Object.freeze([[2, 7], [3, 6], [4, 5]]);
const wcOk = (host, guest) => WC_PAIRS.some(([h, g]) => h === host && g === guest);

/**
 * A field is 7 clubs a conference, seeds 1-7 once each.
 * @param seedOf Map(teamId -> seed)
 * @param confOf Map(teamId -> 'AFC' | 'NFC')
 * @returns string[] problems, empty when the field is whole
 */
export function validateNflField(seedOf, confOf) {
  const errs = [];
  const by = { AFC: new Map(), NFC: new Map() };
  for (const [t, s] of seedOf ?? []) {
    const conf = confOf?.get(String(t)) ?? confOf?.get(t);
    const sd = Number(s);
    if (!by[conf]) { errs.push(`team ${t}: no conference`); continue; }
    if (!Number.isInteger(sd) || sd < 1 || sd > 7) { errs.push(`team ${t}: seed ${s} is outside 1-7`); continue; }
    if (by[conf].has(sd)) errs.push(`${conf} seed ${sd}: teams ${by[conf].get(sd)} and ${t}`);
    else by[conf].set(sd, t);
  }
  for (const conf of ['AFC', 'NFC']) {
    for (let s = 1; s <= 7; s++) if (!by[conf].has(s)) errs.push(`${conf} seed ${s} missing`);
  }
  return errs;
}

/**
 * THE SEEDS AGAINST THE GAMES. Only the Wild Card has arithmetic that holds
 * without re-seeding (the divisional round re-seeds, so it is not checked).
 * @param games staged or placeable games: { id, stage, home, away }
 * @returns string[] problems
 */
export function seedProblems(games = [], seedOf = new Map(), byeSeeds = [1]) {
  const out = [];
  const seed = (t) => (seedOf.has(String(t)) ? Number(seedOf.get(String(t))) : null);
  for (const g of games) {
    if (g.stage !== 'wild_card') continue;
    const h = seed(g.home); const a = seed(g.away);
    if ((h != null && byeSeeds.includes(h)) || (a != null && byeSeeds.includes(a))) {
      out.push(`game ${g.id}: a bye seed is in the Wild Card (${h ?? '?'} v ${a ?? '?'})`);
    } else if (h != null && a != null && !wcOk(h, a)) {
      out.push(`game ${g.id}: seeds ${h} v ${a} are not a Wild Card pairing (2v7, 3v6, 4v5, the better seed hosting)`);
    }
  }
  return out;
}

/**
 * PLACE THE GAMES. `games` are the season's postseason rows:
 *   { id, week, home, away }                 home / away are team ids
 * `confOf` (Map teamId -> 'AFC'|'NFC') lets a game be checked against its own
 * round (every round before the Super Bowl is one conference); optional.
 *
 * @returns {{
 *   stages: Map<string,string>,    game id -> stage, only games placed
 *   skipped: {id, why}[],          listed by the provider but not the bracket
 *   unplaced: {id, why}[],         refused, never guessed
 * }}
 */
export function placeNflGames(games = [], { confOf = null } = {}) {
  const sbWeek = superBowlWeek(games.map((g) => g.week));
  const stages = new Map(); const skipped = []; const unplaced = [];
  for (const g of games) {
    const id = String(g.id);
    if (g.week == null || g.week === '') { unplaced.push({ id, why: 'no week on the game' }); continue; }
    const stage = stageFromWeek(g.week, { sbWeek });
    if (!stage) {
      if (Number(g.week) >= 4) skipped.push({ id, why: `week ${g.week} is past the Super Bowl week ${sbWeek}` });
      else unplaced.push({ id, why: `week ${g.week} is not a playoff round` });
      continue;
    }
    if (confOf) {
      const ch = confOf.get(String(g.home)); const ca = confOf.get(String(g.away));
      if (ch && ca) {
        if (stage === 'super_bowl' && ch === ca) { unplaced.push({ id, why: `Super Bowl between two ${ch} clubs` }); continue; }
        if (stage !== 'super_bowl' && ch !== ca) { unplaced.push({ id, why: `${stage} between ${ch} and ${ca}` }); continue; }
      }
    }
    stages.set(id, stage);
  }
  return { stages, skipped, unplaced };
}

/**
 * THE IMPORT'S WHOLE DECISION, PURE (scripts/nfl-postseason-import.mjs does the
 * reading and the writing around it).
 *
 * @param games    [{ id, slug?, stage, week, home, away }]   the season's POST rows
 * @param seedRows [{ teamId, seed }]                         team_records.playoff_seed, 1-7
 * @param confOf   Map(teamId -> 'AFC'|'NFC')
 * @param hand     Map(teamId -> seed) | null                 --seeds: REPLACES seedRows
 * @param roundOpen { wild_card: boolean }                    is the Wild Card's Run round already open
 * @returns {{
 *   stages, skipped, unplaced,         placeNflGames, plus stored-stage conflicts
 *   toWrite: [{id, stage}],            only games whose stage is NULL
 *   counts: { [stage]: n },
 *   seeds: Map, fieldErrors: string[], problems: string[],
 *   held: string|null                  why the Run rounds must NOT be opened this run
 * }}
 */
export function planNflPostseason({ games = [], seedRows = [], confOf = new Map(), hand = null, roundOpen = {} } = {}) {
  const { stages, skipped, unplaced } = placeNflGames(games, { confOf });
  const toWrite = [];
  for (const g of games) {
    const st = stages.get(String(g.id));
    if (!st) continue;
    if (g.stage == null) toWrite.push({ id: g.id, stage: st });
    else if (g.stage !== st) unplaced.push({ id: String(g.id), why: `stored stage ${g.stage}, the week says ${st}` });
  }
  const counts = {};
  for (const st of stages.values()) counts[st] = (counts[st] ?? 0) + 1;

  const seeds = hand ? new Map([...hand].map(([t, s]) => [String(t), Number(s)]))
    : new Map(seedRows.filter((r) => r.teamId != null && Number(r.seed) >= 1 && Number(r.seed) <= 7).map((r) => [String(r.teamId), Number(r.seed)]));
  const fieldErrors = validateNflField(seeds, confOf);
  const staged = games.filter((g) => stages.has(String(g.id))).map((g) => ({ id: g.id, home: g.home, away: g.away, stage: stages.get(String(g.id)) }));
  const problems = seedProblems(staged, seeds);

  // THE WILD CARD IS THE ONE ROUND A MISSING FIELD HURTS: its board freezes the two byes. Hold the
  // opening - never the staging - until the field is whole and agrees with the games.
  const wcWhole = (counts.wild_card ?? 0) === NFL_GAMES_IN_STAGE.wild_card;
  const held = wcWhole && !roundOpen.wild_card && (fieldErrors.length || problems.length)
    ? `seeds not usable for the Wild Card (${[...fieldErrors, ...problems].slice(0, 3).join('; ')}${fieldErrors.length + problems.length > 3 ? '; ...' : ''})`
    : null;
  return { stages, skipped, unplaced, toWrite, counts, seeds, fieldErrors, problems, held };
}
