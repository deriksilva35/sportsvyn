// lib/run/cfpBracketPool.js - DB reads for the CFP's off-round players (bye / out). Server only.
//
// The Run's round pool (lib/run/footballPool.js cfbPool) holds the clubs the round PLAYS. The picker also
// lists the field's other clubs' players - tagged "Bye in Rd 1" / "Out", greyed, last - so a reader can see
// why a name is not addable. The same cfbPool builds them (nothing cached, nothing written): it is handed
// those clubs as a board of their own.

import { cfbPool } from './footballPool.js';

/** The 12 stored seeds [{ teamId, abbr, name, seed, colors }] (the bracket's own read). */
export async function cfpBracketSeeds(season) {
  const { storedSeeds } = await import('../bracketGame/contest.js');
  return storedSeeds(season);
}

/** cfbPool for the clubs `off` (offClubs()): { byClub }. */
export async function cfbOffPool(contest, off = []) {
  if (!off.length) return { byClub: {} };
  return cfbPool({
    ...contest,
    board: off.map((c) => ({ teamId: c.teamId, abbr: c.abbr, seed: c.seed, bye: false })),
    meta: { ...(contest.meta ?? {}), round: null, matchIds: [], pool: undefined },
  });
}
