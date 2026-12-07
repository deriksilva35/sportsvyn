// lib/bracketGame/picks.js - a bracket's picks and their flow-forward. PURE.
//
// picks = { [slotId]: teamId };  field = Map(seed -> teamId).
// A pick is only possible among the two teams that can reach its slot given the
// picks before it, so changing an early pick clears every later pick that named
// the team no longer getting there (flow-forward). The server applies the same
// rule (prune) so nothing impossible is ever stored.

import { slotById, titleSlot } from './shape.js';

const same = (a, b) => a != null && b != null && String(a) === String(b);

/** The team a side resolves to under these picks, or null (TBD). */
function sideTeam(side, field, picks) {
  if (side.seed != null) return field.get(side.seed) ?? null;
  return picks[side.from] ?? null;
}

/** The two teams that can be picked at a slot: [a, b]; a null side is still TBD. */
export function options(shape, field, picks, slotId) {
  const s = slotById(shape).get(slotId);
  if (!s) return [null, null];
  return [sideTeam(s.a, field, picks), sideTeam(s.b, field, picks)];
}

/**
 * Drop, in play order, every pick that is not among its slot's options. Returns
 * the cleaned picks and the slot ids dropped. Slot ids the shape does not have
 * are dropped too (reported in `unknown`).
 */
export function prune(shape, field, picks) {
  const out = {}; const cleared = [];
  for (const s of shape.slots) {
    const p = picks?.[s.id];
    if (p == null) continue;
    const [a, b] = options(shape, field, out, s.id);
    if (same(p, a)) out[s.id] = a;
    else if (same(p, b)) out[s.id] = b;
    else cleared.push(s.id);
  }
  const known = new Set(shape.slots.map((s) => s.id));
  const unknown = Object.keys(picks ?? {}).filter((k) => !known.has(k));
  return { picks: out, cleared, unknown };
}

/**
 * Pick `teamId` at `slotId`. -> { picks, cleared: [slotIds], ok }
 * ok is false (picks unchanged) when the team cannot be picked there.
 */
export function setPick(shape, field, picks, slotId, teamId) {
  const [a, b] = options(shape, field, picks, slotId);
  if (!same(teamId, a) && !same(teamId, b)) return { picks: { ...picks }, cleared: [], ok: false };
  const next = { ...picks, [slotId]: same(teamId, a) ? a : b };
  const { picks: pruned, cleared } = prune(shape, field, next);
  return { picks: pruned, cleared: cleared.filter((id) => id !== slotId), ok: true };
}

export const progress = (shape, picks) => ({
  made: shape.slots.filter((s) => picks?.[s.id] != null).length, total: shape.slots.length,
});

/** The picked champion (the title slot's pick) or null. */
export const champion = (shape, picks) => picks?.[titleSlot(shape).id] ?? null;

/** A tiebreak is the title game's score: integers 0-150, the champion's higher. -> {champ, opp} | null */
export function cleanTiebreak(tb) {
  if (!tb || typeof tb !== 'object') return null;
  if (tb.champ == null || tb.opp == null || tb.champ === '' || tb.opp === '') return null;
  const c = Number(tb.champ); const o = Number(tb.opp);
  if (!Number.isInteger(c) || !Number.isInteger(o) || c < 0 || o < 0 || c > 150 || o > 150 || c <= o) return null;
  return { champ: c, opp: o };
}
export const validTiebreak = (tb) => cleanTiebreak(tb) != null;

/** Every slot picked AND a valid tiebreak. */
export const complete = (shape, picks, tb) => {
  const { made, total } = progress(shape, picks);
  return made === total && validTiebreak(tb);
};
