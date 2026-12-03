// lib/run/football.js - The Run's football shape, PURE: the six slots, who
// may fill them, and how a game's stat row becomes points and a sub-line.
//
// THE SCORER IS THE WEEKLY'S. fantasyPoints(line, 'ppr') from
// lib/fantasy/scoring.js is the product's one football points table; this file
// only maps a CFB stat row into that function's input (cfbStatLine). There is
// no copy of the table here, so a retune of the Weekly retunes The Run.
//
// SIX A ROUND: QB, RB, WR, WR, FLEX, FLEX (each FLEX = RB / WR / TE; 'flex2' is the
// second one, added 1 Dec - a lineup saved before that simply has it empty).
// THE NFL'S SIX (3 Dec, Derik from NFL TEST RD 1): QB, RB, WR, TE, FLEX, FLEX - the second WR
// becomes a TE-only slot, 'te'. The CFP keeps its two WRs. No K (BDL's live
// CFB feed carries no kicking, so a kicker would read 0 all game and jump at
// the final) and no DST (the Weekly has none; CFB has no team-defense line).

import { fantasyPoints, SCORING, RECEPTION_PTS } from '../fantasy/scoring.js';

export const FOOTBALL_SLOTS = Object.freeze(['qb', 'rb', 'wr1', 'wr2', 'flex', 'flex2']);
export const NFL_FOOTBALL_SLOTS = Object.freeze(['qb', 'rb', 'wr1', 'te', 'flex', 'flex2']);

/** slot -> the position group it holds. FLEX is its own kind. */
export const FOOTBALL_SLOT_KIND = Object.freeze({ qb: 'QB', rb: 'RB', wr1: 'WR', wr2: 'WR', te: 'TE', flex: 'FLEX', flex2: 'FLEX' });
export const FLEX_POSITIONS = Object.freeze(['RB', 'WR', 'TE']);
export const FOOTBALL_SLOT_LABEL = Object.freeze({ qb: 'QB', rb: 'RB', wr1: 'WR', wr2: 'WR', te: 'TE', flex: 'FLEX', flex2: 'FLEX' });

export const footballKindOf = (slot) => FOOTBALL_SLOT_KIND[slot] ?? null;

/** A player's position, upper-cased: player.position, else player.kind. */
export const positionOf = (player) => {
  const p = String(player?.position ?? player?.kind ?? '').trim().toUpperCase();
  return p === 'HB' || p === 'FB' ? 'RB' : p;
};

/** May this player fill this slot? */
export function footballEligible(slot, player) {
  const kind = footballKindOf(slot);
  if (!kind) return false;
  const pos = positionOf(player);
  if (kind === 'FLEX') return FLEX_POSITIONS.includes(pos);
  return pos === kind;
}

const num = (v) => (v == null || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));

/**
 * A cfb_player_game_stats (078) or cfb_live_player_lines (080) row -> the
 * scorer's stat line. The two tables share column names (080's header), so one
 * adapter serves both; the live row simply has no fum_lost / fgm / xpm.
 */
export function cfbStatLine(r = {}) {
  return {
    passCmp: num(r.pass_cmp), passAtt: num(r.pass_att), passYds: num(r.pass_yds),
    passTd: num(r.pass_td), int: num(r.pass_int),
    rushAtt: num(r.rush_car), rushYds: num(r.rush_yds), rushTd: num(r.rush_td),
    rec: num(r.rec), recYds: num(r.rec_yds), recTd: num(r.rec_td),
    fumblesLost: num(r.fum_lost),
    fgm: num(r.fgm), fga: num(r.fga), xp: num(r.xpm),
  };
}

/**
 * An nfl_player_game_stats (049) row -> the scorer's stat line. THE WEEKLY'S OWN
 * MAPPING, field for field (lib/fantasy/playerStats.js toStatLine - that module
 * reads the database at import, which this PURE one must not, so the mapping is
 * restated here and lib/run/nflScoring.test.mjs pins the two equal on every
 * column). NFL rows name rushing attempts rush_att and lost fumbles
 * fumbles_lost where the CFB tables say rush_car / fum_lost.
 */
export function nflStatLine(r = {}) {
  return {
    passCmp: num(r.pass_cmp), passAtt: num(r.pass_att), passYds: num(r.pass_yds),
    passTd: num(r.pass_td), int: num(r.pass_int),
    rushAtt: num(r.rush_att), rushYds: num(r.rush_yds), rushTd: num(r.rush_td),
    tgt: num(r.tgt), rec: num(r.rec), recYds: num(r.rec_yds), recTd: num(r.rec_td),
    fumblesLost: num(r.fumbles_lost),
    fgm: num(r.fgm), fga: num(r.fga), fgLong: num(r.fg_long), xp: num(r.xp),
  };
}

export const FOOTBALL_FORMAT = 'ppr';

/** One NFL game's points for one slot: fantasyPoints(toStatLine(row), 'ppr') - the Weekly's call. */
export function nflLineScore(_slot, row) {
  return fantasyPoints(nflStatLine(row), FOOTBALL_FORMAT);
}

/** One game's points for one slot (the slot does not change the table). */
export function footballLineScore(_slot, row) {
  return fantasyPoints(cfbStatLine(row), FOOTBALL_FORMAT);
}

const n0 = (v) => num(v) ?? 0;

/** The round's sub-line for one slot: "18/27 245 pass · 12-40 rush · 3 TD · 1 INT". */
export function footballLineText(_slot, games = []) {
  if (!games.length) return null;
  // NFL rows say rush_att / fumbles_lost where the CFB tables say rush_car / fum_lost.
  const norm = (g) => ({ ...g, rush_car: g.rush_car ?? g.rush_att, fum_lost: g.fum_lost ?? g.fumbles_lost });
  const s = games.map(norm).reduce((a, g) => {
    for (const k of ['pass_cmp', 'pass_att', 'pass_yds', 'pass_td', 'pass_int', 'rush_car', 'rush_yds',
      'rush_td', 'rec', 'rec_yds', 'rec_td', 'fum_lost']) a[k] = n0(a[k]) + n0(g[k]);
    return a;
  }, {});
  const parts = [];
  if (s.pass_att > 0 || s.pass_yds !== 0) parts.push(`${s.pass_cmp}/${s.pass_att} ${s.pass_yds} pass`);
  if (s.rush_car > 0 || s.rush_yds !== 0) parts.push(`${s.rush_car}-${s.rush_yds} rush`);
  if (s.rec > 0 || s.rec_yds !== 0) parts.push(`${s.rec}-${s.rec_yds} rec`);
  const td = s.pass_td + s.rush_td + s.rec_td;
  if (td) parts.push(`${td} TD`);
  if (s.pass_int) parts.push(`${s.pass_int} INT`);
  if (s.fum_lost) parts.push(`${s.fum_lost} FL`);
  return parts.length ? parts.join(' · ') : '0';
}

/** The card's own words, generated from scoring.js's table so they cannot drift. */
export const FOOTBALL_RULES_LINE = Object.freeze({
  pass: `Pass yd ${1 / SCORING.passYdsPerPt} · TD ${SCORING.passTd} · INT ${SCORING.interception}`,
  skill: `Rush/rec yd ${1 / SCORING.rushYdsPerPt} · TD ${SCORING.rushTd} · Rec ${RECEPTION_PTS[FOOTBALL_FORMAT]} · Fumble lost ${SCORING.fumbleLost}`,
});
