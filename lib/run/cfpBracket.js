// lib/run/cfpBracket.js - The Run · CFP's Bracket tab and the Your-six bye strip. PURE half + one DB read.
//
// NOTHING NEW IS STORED. The bracket is the stored seeds (team_records.playoff_seed, read by
// lib/bracketGame/contest.js storedSeeds) laid on lib/bracketGame/shape.js cfpShape(), with the CFP's
// staged matches on top (the same seed-pair -> slot rule as lib/bracketGame/results.js). So it draws
// before a Run round exists and after a game is final, and the byes are the registry's own
// (lib/run/sports.js byeSeeds) - no seed arithmetic is repeated here.
//
//   bracketModel({ season, seeds, matches, tz })   the tree, results mode: games, sides, byes, who is out
//   roundName(round) / roundStripText(model, round) "Rd 1" / "Playing Rd 1: 8 teams · Bye: GA, UTAH ›"
//   offClubs({ contest, seeds })                   the field's clubs that do NOT play the round (bye / out)
//   readBracketModel(season, { tz })               the DB read: seeds + matches -> bracketModel (null: no field yet)

import { cfpShape, entrants } from '../bracketGame/shape.js';
import { resultsFromMatches } from '../bracketGame/results.js';
import { announcedAt, gameDate } from '../bracketGame/schedule.js';
import { dateTimeKickoffLabel } from '../time/display.js';
import { CONTEST_PAGE_TZ } from '../time/contestLock.js';
import { runSport } from './sports.js';

const SPEC = runSport('cfb');
const FIRST = SPEC.rounds[0];

/** The rounds' short names as a reader says them: Rd 1 / QF / Semis / Final. */
export const CFP_ROUND_NAME = Object.freeze({ first_round: 'Rd 1', quarterfinal: 'QF', semifinal: 'Semis', final: 'Final' });
export const roundName = (round) => CFP_ROUND_NAME[round] ?? String(round ?? '');

const SEED_FIELD_SIZE = 12;

/** PURE. A staged match -> the slot it fills (found from its two clubs' seeds, results.js's rule), or null. */
function slotOf(shape, ent, seedOf, m) {
  const h = seedOf.get(String(m.home_team_id)); const a = seedOf.get(String(m.away_team_id));
  if (h == null || a == null) return null;
  return shape.slots.find((s) => { const e = ent.get(s.id); return (e.a.has(h) && e.b.has(a)) || (e.a.has(a) && e.b.has(h)); }) ?? null;
}

/**
 * PURE. The bracket, as results.
 *
 * @param seeds    [{ teamId, abbr, name, seed, colors }] - the 12 stored seeds
 * @param matches  [{ home_team_id, away_team_id, home_score, away_score, status, kickoff_at, tbd, bowl }]
 * @returns { rounds: [{ key, name, state, games: [{ id, round, status, when, bowl, sides: [{ seed, team, score, state }] }] }],
 *            byes: [{ seed, team, slotId, plays }], out: Set(teamId), teams: Map(teamId -> team), complete }
 *   side.state: 'alive' | 'won' | 'out' | 'tbd'   (tbd = the team is not decided yet)
 */
export function bracketModel({ season, seeds = [], matches = [], tz = CONTEST_PAGE_TZ, shape = cfpShape() } = {}) {
  if (seeds.length !== SEED_FIELD_SIZE) return null;
  const teamBySeed = new Map(seeds.map((s) => [Number(s.seed), { ...s, teamId: Number(s.teamId), seed: Number(s.seed) }]));
  const field = new Map([...teamBySeed].map(([seed, t]) => [seed, t.teamId]));
  const teams = new Map([...teamBySeed.values()].map((t) => [t.teamId, t]));
  const seedOf = new Map([...field].map(([seed, team]) => [String(team), seed]));
  const ent = entrants(shape);
  const results = resultsFromMatches(shape, field, matches);
  const matchBySlot = new Map();
  for (const m of matches) { const s = slotOf(shape, ent, seedOf, m); if (s) matchBySlot.set(s.id, m); }

  const out = new Set(Object.values(results).map((r) => r.loser));
  const sideTeam = (sd) => (sd.seed != null ? teamBySeed.get(sd.seed) ?? null
    : results[sd.from] ? teams.get(results[sd.from].winner) ?? null : null);

  const games = new Map();
  for (const s of shape.slots) {
    const m = matchBySlot.get(s.id) ?? null;
    const res = results[s.id] ?? null;
    const status = res ? 'final' : m?.status === 'live' ? 'live' : m ? 'scheduled' : 'tbd';
    const at = m?.kickoff_at ? new Date(m.kickoff_at).toISOString() : announcedAt(season, s.id);
    const tbd = m?.tbd === true;
    const scoreOf = (t) => {
      if (!m || t == null || m.home_score == null || m.away_score == null || status === 'scheduled' || status === 'tbd') return null;
      return Number(String(m.home_team_id) === String(t.teamId) ? m.home_score : String(m.away_team_id) === String(t.teamId) ? m.away_score : NaN);
    };
    games.set(s.id, {
      id: s.id, round: s.round, status, bowl: m?.bowl ?? null,
      at: at ?? null, when: at ? dateTimeKickoffLabel(at, { tz, generic: true, tbd }) : null,
      day: at ? gameDate(at, tz) : null,
      sides: [s.a, s.b].map((sd) => {
        const t = sideTeam(sd);
        const sc = scoreOf(t);
        return {
          seed: t?.seed ?? sd.seed ?? null, team: t, score: Number.isFinite(sc) ? sc : null, src: sd.from ?? null,
          state: t == null ? 'tbd' : res ? (res.winner === t.teamId ? 'won' : 'out') : out.has(t.teamId) ? 'out' : 'alive',
        };
      }),
    });
  }

  const rounds = shape.rounds.map((r, i) => {
    const gs = shape.slots.filter((s) => s.round === i).map((s) => games.get(s.id));
    const finals = gs.filter((g) => g.status === 'final').length;
    return { key: r.key, name: roundName(r.key), games: gs, finals, state: finals === gs.length ? 'done' : 'ahead' };
  });
  // THE ROUND BEING PLAYED: the first that is not done.
  const on = rounds.find((r) => r.state !== 'done');
  if (on) on.state = 'on';

  const byeSeeds = new Set(SPEC.byeSeeds[FIRST] ?? []);
  const byes = [...byeSeeds].sort((a, b) => a - b).map((seed) => {
    const slot = shape.slots.find((s) => s.round === 1 && s.a.seed === seed);
    const team = teamBySeed.get(seed);
    return { seed, team, slotId: slot?.id ?? null, plays: slot ? games.get(slot.id).day : null };
  });

  return { season, rounds, byes, out, teams, results, complete: rounds.every((r) => r.state === 'done') };
}

/**
 * PURE. The Your-six strip, per round chip. Says plainly who plays, who has the bye, and - once a round has
 * been played - who is still alive.
 *
 *   before Rd 1:  "Playing Rd 1: 8 teams · Bye: GA, UTAH, ND, WAKE"
 *   QF, Rd 1 not done: "Playing QF: 4 teams so far (4 still to be decided)"
 *   after Rd 1:   "Rd 1 played · Alive: 8 teams"
 *   after Final:  "Final played · Champion: OSU"
 * -> { text, byes: [abbr], alive: n|null, playing: n }
 */
export function roundStripText(model, round) {
  if (!model) return null;
  const idx = model.rounds.findIndex((r) => r.key === round);
  if (idx < 0) return null;
  const r = model.rounds[idx];
  const name = r.name;
  const teamsIn = new Set();
  for (const g of r.games) for (const s of g.sides) if (s.team) teamsIn.add(s.team.teamId);
  const total = r.games.length * 2;
  const byes = round === FIRST ? model.byes.map((b) => b.team?.abbr).filter(Boolean) : [];
  if (r.state === 'done') {
    const lost = new Set();
    for (let i = 0; i <= idx; i++) for (const g of model.rounds[i].games) for (const s of g.sides) if (s.state === 'out') lost.add(s.team.teamId);
    const alive = model.teams.size - lost.size;
    const champ = idx === model.rounds.length - 1 ? r.games[0].sides.find((s) => s.state === 'won')?.team : null;
    return { text: champ ? `${name} played · Champion: ${champ.abbr}` : `${name} played · Alive: ${alive} teams`, byes, alive, playing: teamsIn.size };
  }
  const n = teamsIn.size;
  let text = n === total ? `Playing ${name}: ${n} teams` : `Playing ${name}: ${n} teams so far (${total - n} still to be decided)`;
  if (byes.length) text += ` · Bye: ${byes.join(', ')}`;
  if (r.finals > 0) text += ` · ${r.finals} of ${r.games.length} games played`;
  return { text, byes, alive: null, playing: n };
}

/**
 * PURE. The field's clubs that do not play this Run round, with why: 'bye' (the first round's seeds 1-4) or
 * 'out' (not on the round's board any more). `contest` is the Run round (board = its clubs).
 * -> [{ teamId, abbr, name, seed, colors, state }]
 */
export function offClubs({ contest = null, seeds = [] } = {}) {
  if (!contest || (contest.sport ?? 'cfb') !== 'cfb') return [];
  const round = contest.meta?.round ?? null;
  const byeSeeds = new Set(SPEC.byeSeeds[round] ?? []);
  const alive = new Set((contest.board ?? []).filter((c) => !c.bye && !(c.seed != null && byeSeeds.has(Number(c.seed)))).map((c) => Number(c.teamId)));
  return seeds.filter((s) => !alive.has(Number(s.teamId)))
    .map((s) => ({ teamId: Number(s.teamId), abbr: s.abbr ?? null, name: s.name ?? null, seed: Number(s.seed), colors: s.colors ?? null,
      state: byeSeeds.has(Number(s.seed)) ? 'bye' : 'out' }))
    .sort((a, b) => a.seed - b.seed);
}

/** DB. The CFP's staged games for a season, with what the tree prints. */
export async function cfpBracketMatches(season) {
  const { sql } = await import('../db.js');
  return sql`
    SELECT m.home_team_id, m.away_team_id, m.home_score, m.away_score, m.status, m.kickoff_at,
           COALESCE((m.metadata->>'kickoff_tbd')::boolean, false) AS tbd,
           COALESCE(m.metadata->'cfbd_playoff'->>'bowlName', m.metadata->>'bowl') AS bowl
      FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = 'cfb'
     WHERE m.season_year = ${Number(season)} AND m.season_phase = 'POST' AND m.stage IS NOT NULL`;
}

/** DB. seeds + matches -> bracketModel; null when the 12 seeds are not stored (nothing to draw). Throws on a failed read. */
export async function readBracketModel(season, { tz = CONTEST_PAGE_TZ } = {}) {
  const { storedSeeds } = await import('../bracketGame/contest.js');
  const [seeds, matches] = await Promise.all([storedSeeds(season), cfpBracketMatches(season)]);
  return { model: bracketModel({ season, seeds, matches, tz }), seeds };
}
