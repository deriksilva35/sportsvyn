// lib/bracketGame/results.js - the CFP's finished games, as slot results.
//
// The matches carry no bracket slot of their own (matches.stage is the round,
// and stage is written from the seeds). A game's slot is found from its TWO TEAMS'
// SEEDS: the slot in which one seed can enter on one side and the other on the
// other (entrants(), derived from the shape, so the same rule serves any shape).
// Only a final game with a winner is a result.

import { entrants, cfpShape } from './shape.js';

/**
 * PURE. matches: [{ home_team_id, away_team_id, home_score, away_score, status }]
 * field: Map(seed -> teamId). -> { [slotId]: { winner, loser, final: true, champPts, oppPts } }
 * A game whose teams are not both in the field, that cannot meet in the shape, that is not final,
 * or that ended level is skipped - nothing is guessed.
 */
export function resultsFromMatches(shape, field, matches = []) {
  const seedOf = new Map([...field].map(([seed, team]) => [String(team), seed]));
  const ent = entrants(shape);
  const out = {};
  for (const m of matches) {
    if (m.status !== 'final') continue;
    const h = seedOf.get(String(m.home_team_id)); const a = seedOf.get(String(m.away_team_id));
    if (h == null || a == null) continue;
    const hs = m.home_score == null ? null : Number(m.home_score);
    const as = m.away_score == null ? null : Number(m.away_score);
    if (hs == null || as == null || hs === as) continue;
    const slot = shape.slots.find((s) => {
      const e = ent.get(s.id);
      return (e.a.has(h) && e.b.has(a)) || (e.a.has(a) && e.b.has(h));
    });
    if (!slot) continue;
    const homeWon = hs > as;
    out[slot.id] = {
      winner: Number(homeWon ? m.home_team_id : m.away_team_id),
      loser: Number(homeWon ? m.away_team_id : m.home_team_id),
      final: true, champPts: Math.max(hs, as), oppPts: Math.min(hs, as),
    };
  }
  return out;
}

/** The CFP's postseason games for a season (league cfb, POST, staged). */
export async function cfpMatches(season) {
  const { sql } = await import('../db.js');   // lazy: resultsFromMatches above stays importable without a database
  return sql`
    SELECT m.id, m.home_team_id, m.away_team_id, m.home_score, m.away_score, m.status, m.stage, m.kickoff_at
      FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = 'cfb'
     WHERE m.season_year = ${Number(season)} AND m.season_phase = 'POST' AND m.stage IS NOT NULL`;
}

/** contest: { season, shape?, field: Map(seed -> teamId) } (see contest.js bracketContest). -> slot results. */
export async function bracketResults(contest, { matches = null } = {}) {
  const rows = matches ?? await cfpMatches(contest.season);
  return resultsFromMatches(contest.shape ?? cfpShape(), contest.field, rows);
}
