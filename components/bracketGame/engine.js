// components/bracketGame/engine.js - THE ONE FILE the screens read the engine through.
//
// The pure engine is lib/bracketGame/{shape,picks,score}.js (docs/design/bracket-cfp.md). The
// screens never import it anywhere else, so a rename on the engine's side is a one-line change
// here. Client-safe: nothing below touches the database. No bracket arithmetic lives in this
// file or in the components - it only adapts shapes (a Map for the field, ids for sides).

import * as picksEngine from '../../lib/bracketGame/picks.js';

/** field arrives from the server as [[seed, teamId], ...]; the engine wants Map(seed -> teamId). */
export const fieldOf = (pairs = []) => new Map(pairs.map(([seed, id]) => [Number(seed), id]));

/** The two team ids that can be picked in a slot ([a, b], null = not decided yet). */
export function slotTeams(shape, field, picks, slotId) {
  const o = picksEngine.options(shape, field, picks, slotId) ?? [];
  const side = (s) => (s == null ? null : (typeof s === 'object' ? (s.teamId ?? s.id ?? null) : s));
  return [side(o[0]), side(o[1])];
}

/** setPick: { picks, cleared: [slotId] } - flow-forward, later picks that named a team that can no longer arrive are cleared. */
export function applyPick(shape, field, picks, slotId, teamId) {
  const r = picksEngine.setPick(shape, field, picks, slotId, teamId);
  return { picks: r.picks, cleared: r.cleared ?? [] };
}

export const progressOf = (shape, picks) => picksEngine.progress(shape, picks);
export const championOf = (shape, picks) => picksEngine.champion(shape, picks) ?? null;
export const isComplete = (shape, picks, tb) => picksEngine.complete(shape, picks, tb) === true;

/** A slot's `round` is an INDEX into shape.rounds. Slots of one round (by its key), in the shape's order. */
export const slotsOfRound = (shape, roundKey) => {
  const i = shape.rounds.findIndex((r) => r.key === roundKey);
  return shape.slots.filter((s) => s.round === i);
};
export const roundOfSlot = (shape, slot) => shape.rounds[slot.round];

/**
 * THE TREE'S COLUMNS IN BRACKET ORDER, for any shape: walk back from the title game through each
 * slot's feeders (side a before side b), so every box sits beside the game it feeds. Shape order
 * (QF-1, QF-2, QF-3, QF-4 / R1 by seed) put a first-round winner beside a quarterfinal it never
 * reaches. -> [[slot, ...] per round index]
 */
export function treeColumns(shape) {
  const byId = new Map(shape.slots.map((x) => [x.id, x]));
  const cols = shape.rounds.map(() => []);
  const seen = new Set();
  const visit = (id) => {
    const slot = byId.get(id);
    if (!slot || seen.has(id)) return;
    seen.add(id);
    for (const side of [slot.a, slot.b]) if (side?.from) visit(side.from);
    cols[slot.round].push(slot);
  };
  visit(titleSlotOf(shape)?.id);
  for (const x of shape.slots) if (!seen.has(x.id)) cols[x.round].push(x); // anything unreachable keeps shape order
  return cols;
}
/** The title game: the last slot (the engine's titleSlot). */
export const titleSlotOf = (shape) => shape.slots[shape.slots.length - 1];

/** The tiebreak as the engine takes it, or null when either box is blank or not a whole number. */
export function parseTb(champ, opp) {
  const ok = (v) => /^\d{1,3}$/.test(String(v ?? '').trim());
  if (!ok(champ) || !ok(opp)) return null;
  return { champ: Number(champ), opp: Number(opp) };
}
