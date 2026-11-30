// lib/run/footballPool.js - the CFP pool: who is pickable this round.
//
// PLACEHOLDER, OWNED BY THE POOL BUILDER. The engine (lib/run/pool.js poolFor)
// dispatches here for sport 'cfb'; the real reader replaces this body. The
// contract it must return (lib/run/sports.js):
//
//   { builtAt, byClub: { [teamId]: [{ playerId (players.id, CFBD id space),
//     name, short, position ('QB'|'RB'|'WR'|'TE'), kind (= position), teamId,
//     team, ppg }] }, incomplete }
//
// Until then every club is empty and the pool says so (incomplete: true), and
// nothing is cached onto the contest.

export async function cfbPool(contest /* , { rebuild = false } = {} */) {
  const byClub = {};
  for (const c of (contest?.board ?? []).filter((x) => !x.bye)) byClub[String(c.teamId)] = [];
  return { builtAt: new Date().toISOString(), byClub, incomplete: true, pending: 'football pool not built' };
}
