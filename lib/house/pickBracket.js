// lib/house/pickBracket.js - the house's brackets. PURE.
//
// THE CHALK takes the better seed (lower number) in every game; THE FADE the worse
// one; THE GUT is seeded-random. THE HOMER skips (HOMER_TEAMS are NFL clubs; a
// homer with no dog in the fight has no opinion). Each files a title-game
// tiebreak. Deterministic: the Gut's noise comes from contest id + persona, so a
// re-run files the same bracket.

import { options } from '../bracketGame/picks.js';

/** mulberry32 seeded by a string. */
export function seededRng(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  let s = h >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function build(shape, field, choose) {
  const seedOf = new Map([...field].map(([seed, team]) => [String(team), seed]));
  const picks = {};
  for (const s of shape.slots) {
    const [a, b] = options(shape, field, picks, s.id);
    if (a == null || b == null) continue;
    picks[s.id] = choose(a, b, seedOf);
  }
  return picks;
}

export const chalkBracket = (shape, field) => ({
  picks: build(shape, field, (a, b, sd) => (sd.get(String(a)) <= sd.get(String(b)) ? a : b)),
  tiebreak: { champ: 31, opp: 24 },
});

export const fadeBracket = (shape, field) => ({
  picks: build(shape, field, (a, b, sd) => (sd.get(String(a)) <= sd.get(String(b)) ? b : a)),
  tiebreak: { champ: 24, opp: 21 },
});

export function gutBracket(shape, field, rng) {
  const picks = build(shape, field, (a, b) => (rng() < 0.5 ? a : b));
  const champ = 20 + Math.floor(rng() * 22);
  const opp = Math.max(0, champ - 1 - Math.floor(rng() * 14));
  return { picks, tiebreak: { champ, opp } };
}

/** persona key -> { picks, tiebreak } | null (no method). */
export function pickBracket(personaKey, shape, field, contestId) {
  if (personaKey === 'chalk') return chalkBracket(shape, field);
  if (personaKey === 'fade') return fadeBracket(shape, field);
  if (personaKey === 'gut') return gutBracket(shape, field, seededRng(`${contestId}:gut`));
  return null;
}
