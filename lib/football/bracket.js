// lib/football/bracket.js - the College Football Playoff bracket: which round a
// game belongs to, and which seed each club carries. PURE (run-cfp-1, piece D).
//
// THE PROVIDER DOES CARRY IT, UNLIKE MLB. Probed 30 Nov 2026 against CFBD
// /games?year=2025&seasonType=postseason: every CFP game has
//   notes    "College Football Playoff Quarterfinal at the Goodyear Cotton Bowl Classic"
//   playoff  { competition:'cfp', round:'quarterfinal', bracketSlot:'QF3',
//              homeSeed:2, awaySeed:10, bowlName:... }
// (FCS / Division II / III playoff games carry notes and playoff:null; they are
// not ours.) lib/gridiron/sync.js keeps both on matches.metadata as cfbd_notes
// and cfbd_playoff.
//
// THREE SOURCES, IN THIS ORDER, AND THEY MUST AGREE:
//   1. cfbd_playoff.round        the provider's own field
//   2. cfbd_notes                the same round, said in words
//   3. the seeds                 two clubs' seeds fix the round by themselves
//                                (stageBySeeds) - the bracket's own arithmetic,
//                                the football analogue of MLB's backtrack.
// Where two sources disagree, or none can say, the game is UNPLACED and the
// caller refuses to write it: a wrong stage opens the wrong Run round (Risk 3
// in docs/design/football-run-seam.md). Nothing here ever guesses.
//
// THE 12-TEAM FORMAT (2025 on): seeds 5-12 play the first round (5v12, 6v11,
// 7v10, 8v9); seeds 1-4 host the quarterfinals against the winners, which is
// fixed by the bracket: 1 hosts the 8/9 winner, 2 the 7/10, 3 the 6/11, 4 the
// 5/12. Semifinals pair the 1 and 4 quarters, and the 2 and 3 quarters; the
// final is one club from each half.

/** The four rounds, in bracket order. matches.stage values AND Run round keys. */
export const STAGES = Object.freeze(['first_round', 'quarterfinal', 'semifinal', 'final']);
export const GAMES_IN_STAGE = Object.freeze({ first_round: 4, quarterfinal: 4, semifinal: 2, final: 1 });
export const STAGE_LABEL = Object.freeze({
  first_round: 'First Round', quarterfinal: 'Quarterfinal', semifinal: 'Semifinal', final: 'National Championship',
});
export const isStage = (s) => STAGES.includes(s);

/** CFBD's playoff.round -> our stage. 'championship' is CFBD's word for the final. */
const ROUND = Object.freeze({
  first_round: 'first_round', quarterfinal: 'quarterfinal', semifinal: 'semifinal',
  championship: 'final', final: 'final', national_championship: 'final',
});
export const stageFromRound = (r) => ROUND[String(r ?? '').trim().toLowerCase()] ?? null;

/**
 * The round from CFBD's `notes`. Only a CFP game: the notes must say "College
 * Football Playoff" (the FCS and Division II/III championships also have a
 * "Semifinal" and a "Championship" and are not this bracket).
 * @returns {string|null} a stage, or null when the notes are not a CFP round
 */
export function stageFromNotes(notes) {
  const s = String(notes ?? '');
  if (!/college football playoff/i.test(s)) return null;
  if (/national championship/i.test(s)) return 'final';
  if (/semi-?final/i.test(s)) return 'semifinal';
  if (/quarter-?final/i.test(s)) return 'quarterfinal';
  if (/first round/i.test(s)) return 'first_round';
  return null;
}

/** The fields of CFBD's playoff object we keep (sync.js writes this, not the whole object). */
export function cfbdPlayoff(p) {
  if (!p || typeof p !== 'object') return null;
  return {
    round: p.round ?? null, bracketSlot: p.bracketSlot ?? null,
    homeSeed: p.homeSeed ?? null, awaySeed: p.awaySeed ?? null, bowlName: p.bowlName ?? null,
  };
}

/** Which quarterfinal a seed lives in, by the host's seed (1-4). Null for a seed outside 1-12. */
export function quarterOf(seed) {
  const s = Number(seed);
  if (!Number.isInteger(s) || s < 1 || s > 12) return null;
  if (s <= 4) return s;
  const partner = 17 - s;            // the first-round opponent: 5<->12, 6<->11, 7<->10, 8<->9
  const t = Math.min(s, partner);    // 5, 6, 7 or 8
  return { 5: 4, 6: 3, 7: 2, 8: 1 }[t];
}

/**
 * THE BRACKET'S OWN ARITHMETIC: two seeds -> the one round they can meet in,
 * or null when they cannot meet at all in this format.
 *   first_round   both 5-12 and from one quarter (the pairs that sum to 17)
 *   quarterfinal  a 1-4 host against a 5-12 club from the quarter that host owns
 *   semifinal     quarters 1+4 or 2+3
 *   final         one club from quarters 1/4, the other from 2/3
 */
export function stageBySeeds(a, b) {
  const x = Number(a); const y = Number(b);
  const qa = quarterOf(x); const qb = quarterOf(y);
  if (qa == null || qb == null || x === y) return null;
  if (qa === qb) {
    // one quarter holds a host (1-4) and the two clubs that meet for it in the
    // first round; two clubs from it are that first-round pair (5v12 ... 8v9),
    // and a host with either of them is its quarterfinal.
    return x >= 5 && y >= 5 ? 'first_round' : 'quarterfinal';
  }
  const half = (q) => (q === 1 || q === 4 ? 'A' : 'B');
  return half(qa) === half(qb) ? 'semifinal' : 'final';
}

const stageOfGame = (g) => {
  const fromRound = stageFromRound(g.playoff?.round);
  const fromNotes = stageFromNotes(g.notes);
  return { fromRound, fromNotes };
};

/**
 * THE SEEDS CFBD CARRIES. Every CFP game's playoff object names the seed of
 * each side, so the seeds of every club that has PLAYED OR BEEN SCHEDULED are
 * on the games; a first-round bye (seeds 1-4) appears with its quarterfinal.
 * @returns {{ seedOf: Map<string, number>, conflicts: string[] }} keyed by String(teamId)
 */
export function seedsFromGames(games = []) {
  const seedOf = new Map(); const conflicts = [];
  const put = (team, seed) => {
    const sd = Number(seed);
    if (team == null || !Number.isInteger(sd) || sd < 1 || sd > 12) return;
    const k = String(team);
    if (seedOf.has(k) && seedOf.get(k) !== sd) conflicts.push(`team ${k}: seed ${seedOf.get(k)} and ${sd}`);
    else seedOf.set(k, sd);
  };
  for (const g of games) {
    if (!g.playoff) continue;
    put(g.home, g.playoff.homeSeed); put(g.away, g.playoff.awaySeed);
  }
  // two clubs on one seed is as wrong as one club on two
  const by = new Map();
  for (const [t, s] of seedOf) by.set(s, [...(by.get(s) ?? []), t]);
  for (const [s, ts] of by) if (ts.length > 1) conflicts.push(`seed ${s}: teams ${ts.join(', ')}`);
  return { seedOf, conflicts };
}

/**
 * PLACE THE GAMES. `games` are the season's postseason rows that could be CFP:
 *   { id, home, away, notes, playoff }       home/away are team ids
 * `seedOf` (Map teamId -> seed, optional) is a hand-entered field, used where
 * CFBD has no seeds yet (selection day) and checked against CFBD's where it has.
 *
 * @returns {{
 *   stages: Map<string,string>,   game id -> stage, only for games placed
 *   seeds: Map<string,number>,    team id -> seed, the merged field
 *   unplaced: {id, why}[],        refused, never guessed
 *   conflicts: string[],          the seeds disagree with each other
 *   how: Map<string,string>       game id -> 'playoff' | 'notes' | 'seeds'
 * }}
 */
export function placeGames(games = [], { seedOf: given = null } = {}) {
  const { seedOf: fromGames, conflicts } = seedsFromGames(games);
  const seeds = new Map(fromGames);
  if (given) {
    for (const [t, s] of given) {
      const k = String(t);
      if (seeds.has(k) && seeds.get(k) !== Number(s)) conflicts.push(`team ${k}: CFBD says ${seeds.get(k)}, hand-entered ${s}`);
      else seeds.set(k, Number(s));
    }
  }
  const stages = new Map(); const how = new Map(); const unplaced = [];
  for (const g of games) {
    const id = String(g.id);
    const { fromRound, fromNotes } = stageOfGame(g);
    const sa = seeds.get(String(g.home)); const sb = seeds.get(String(g.away));
    const fromSeeds = sa != null && sb != null ? stageBySeeds(sa, sb) : null;
    const said = [fromRound, fromNotes].filter(Boolean);
    if (new Set(said).size > 1) { unplaced.push({ id, why: `playoff.round ${fromRound} vs notes ${fromNotes}` }); continue; }
    const named = said[0] ?? null;
    if (named) {
      // The provider named it. If the seeds can also say, they must agree.
      if (fromSeeds && fromSeeds !== named) { unplaced.push({ id, why: `${named} by ${fromRound ? 'playoff' : 'notes'}, ${fromSeeds} by seeds ${sa} v ${sb}` }); continue; }
      stages.set(id, named); how.set(id, fromRound ? 'playoff' : 'notes'); continue;
    }
    // Nothing named it. A game is ours only if BOTH clubs are in the field.
    if (sa == null && sb == null) continue;                      // a bowl, not the bracket
    if (sa == null || sb == null) { unplaced.push({ id, why: `one club seeded (${sa ?? sb}), the other not in the field` }); continue; }
    if (!fromSeeds) { unplaced.push({ id, why: `seeds ${sa} v ${sb} cannot meet in this bracket` }); continue; }
    stages.set(id, fromSeeds); how.set(id, 'seeds');
  }
  return { stages, seeds, unplaced, conflicts, how };
}

/**
 * First-round pairs from a seed map, for the preview and the import's table:
 * [[5,12],[6,11],[7,10],[8,9]] as team ids. Null where a seed is missing.
 */
export function firstRoundPairs(seedOf) {
  const team = new Map([...seedOf].map(([t, s]) => [Number(s), t]));
  return [[5, 12], [6, 11], [7, 10], [8, 9]].map(([a, b]) => ({
    seeds: [a, b], teams: [team.get(a) ?? null, team.get(b) ?? null],
  }));
}

/** A seeds list must be exactly seeds 1-12 once each, or it is not the field. */
export function validateField(seedOf) {
  const errs = [];
  const seen = new Map();
  for (const [t, s] of seedOf) {
    if (!Number.isInteger(Number(s)) || s < 1 || s > 12) errs.push(`team ${t}: seed ${s} is outside 1-12`);
    else if (seen.has(Number(s))) errs.push(`seed ${s}: teams ${seen.get(Number(s))} and ${t}`);
    else seen.set(Number(s), t);
  }
  for (let s = 1; s <= 12; s++) if (!seen.has(s)) errs.push(`seed ${s} missing`);
  return errs;
}
