// lib/bracketGame/shape.js - A BRACKET SHAPE IS DATA. PURE.
//
// ONE GAME, MANY SHAPES: nothing in the engine (picks, score, settle) knows "CFP",
// "12" or "4 rounds"; it takes a shape. A shape is
//   { key, rounds: [{ key, label, short, points }], slots: [{ id, round, a, b }] }
// where each side a/b is { seed: n } (a team enters here) or { from: slotId }
// (the winner of that slot). `slots` is in play order (every slot after the
// slots it reads from), and `round` indexes `rounds`.
//
// THE CFP SHAPE IS BUILT FROM lib/football/bracket.js (firstRoundPairs, quarterOf,
// STAGES): the CFP arithmetic lives there once and is not re-derived here.

import { STAGES, STAGE_LABEL, firstRoundPairs, quarterOf } from '../football/bracket.js';

const CFP_POINTS = Object.freeze({ first_round: 10, quarterfinal: 20, semifinal: 40, final: 80 });
const CFP_SHORT = Object.freeze({ first_round: 'First round', quarterfinal: 'Quarters', semifinal: 'Semis', final: 'Title' });

/** The 12-team CFP shape. Slot ids are stable strings: R1-8v9, QF-1, SF-14, F. */
export function cfpShape() {
  const rounds = STAGES.map((key) => ({ key, label: STAGE_LABEL[key], short: CFP_SHORT[key], points: CFP_POINTS[key] }));
  const identity = new Map(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1]));
  const r1 = firstRoundPairs(identity).map((p) => ({
    id: `R1-${p.seeds[0]}v${p.seeds[1]}`, round: 0, a: { seed: p.seeds[0] }, b: { seed: p.seeds[1] }, quarter: quarterOf(p.seeds[0]),
  }));
  const qf = [1, 2, 3, 4].map((q) => ({
    id: `QF-${q}`, round: 1, a: { seed: q }, b: { from: r1.find((s) => s.quarter === q).id },
  }));
  const sf = [
    { id: 'SF-14', round: 2, a: { from: 'QF-1' }, b: { from: 'QF-4' } },
    { id: 'SF-23', round: 2, a: { from: 'QF-2' }, b: { from: 'QF-3' } },
  ];
  const f = [{ id: 'F', round: 3, a: { from: 'SF-14' }, b: { from: 'SF-23' } }];
  return {
    key: 'cfp12', rounds,
    slots: [...r1.map(({ quarter, ...s }) => s), ...qf, ...sf, ...f],
  };
}

/** The seed order of a standard bracket: 2 -> [1,2]; 4 -> [1,4,2,3]; 8 -> [1,8,4,5,2,7,3,6]. */
function seedOrder(n) {
  let order = [1];
  for (let size = 1; size < n; size *= 2) order = order.flatMap((s) => [s, size * 2 + 1 - s]);
  return order;
}

/**
 * A single-elimination shape for n teams (a power of two). ncaaShape(64): six
 * rounds, 63 slots, 10/20/40/80/160/320. Written and tested to prove the engine
 * has no CFP-only assumption; wired to no page.
 */
export function singleElimShape(n, { key = `elim${n}`, labels = null } = {}) {
  const rounds = Math.log2(n);
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error(`singleElimShape needs a power of two, got ${n}`);
  const roundDefs = Array.from({ length: rounds }, (_, r) => {
    const games = n >> (r + 1);
    const label = labels?.[r] ?? (games === 1 ? 'Championship' : games === 2 ? 'Final Four' : `Round of ${games * 2}`);
    return { key: `r${games * 2}`, label, short: label, points: 10 * 2 ** r };
  });
  const slots = [];
  let prev = seedOrder(n).map((s) => ({ seed: s }));
  for (let r = 0; r < rounds; r++) {
    const next = [];
    for (let i = 0; i < prev.length; i += 2) {
      const id = r === 0 ? `R1-${prev[i].seed}v${prev[i + 1].seed}` : `R${r + 1}-${i / 2 + 1}`;
      slots.push({ id, round: r, a: prev[i], b: prev[i + 1] });
      next.push({ from: id });
    }
    prev = next;
  }
  return { key, rounds: roundDefs, slots };
}

export const ncaaShape = (n = 64) => singleElimShape(n, { key: `ncaa${n}` });

/** Total points a perfect bracket scores. */
export const perfectScore = (shape) => shape.slots.reduce((s, sl) => s + shape.rounds[sl.round].points, 0);

export const slotById = (shape) => new Map(shape.slots.map((s) => [s.id, s]));

/** The seeds that can ever enter each slot, per side: Map(slotId -> { a: Set, b: Set }). */
export function entrants(shape) {
  const by = slotById(shape);
  const memo = new Map();
  const side = (sd) => (sd.seed != null ? new Set([sd.seed]) : of(sd.from));
  const of = (id) => {
    if (!memo.has(id)) { const s = by.get(id); memo.set(id, new Set([...side(s.a), ...side(s.b)])); }
    return memo.get(id);
  };
  return new Map(shape.slots.map((s) => [s.id, { a: side(s.a), b: side(s.b) }]));
}

/** The title game: the last slot. */
export const titleSlot = (shape) => shape.slots[shape.slots.length - 1];

/** A shape from a stored key (the contest stores the shape itself; this is the fallback). */
export const shapeByKey = (key) => (key === 'cfp12' ? cfpShape() : String(key ?? '').startsWith('ncaa') ? ncaaShape(Number(key.slice(4))) : null);
