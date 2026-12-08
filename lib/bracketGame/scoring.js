// lib/bracketGame/scoring.js - A LEAGUE'S BRACKET RULES: how a right pick is worth, and how ties break. PURE.
//
//   rules = { maxEntries: 1-5, preset, roundPoints: int[] | null (custom only), tiebreak }
//   preset: standard   the shape's own round points (CFP 10/20/40/80)
//           upset      standard + the winner's seed (a 9 over an 8 pays 10 + 9)
//           seedxround winner's seed x round number (1..4)
//           flat       1 per right pick
//           custom     the owner's points per round, whole numbers 0-1000
//   tiebreak: title (closest title-game total, then margin: the Sportsvyn rule) | total (total only) | none
//
// score.js takes the result of pointsFor() as its { points }, so the pure engine stays one function.

export const PRESETS = Object.freeze(['standard', 'upset', 'seedxround', 'flat', 'custom']);
export const TIEBREAKS = Object.freeze(['title', 'total', 'none']);

export const PRESET_LABEL = Object.freeze({
  standard: 'Standard', upset: 'Upset bonus', seedxround: 'Seed x round', flat: 'Flat 1', custom: 'Custom',
});
export const PRESET_HELP = Object.freeze({
  standard: 'The Sportsvyn points: 10 / 20 / 40 / 80.',
  upset: 'Standard points plus the winner\'s seed. Picking the long shot pays.',
  seedxround: 'The winner\'s seed times the round number (1 to 4).',
  flat: 'Every right pick is worth 1.',
  custom: 'You set the points for each round.',
});
export const TIEBREAK_LABEL = Object.freeze({
  title: 'Title game score', total: 'Title game total only', none: 'No tiebreak',
});
export const TIEBREAK_HELP = Object.freeze({
  title: 'Closest title-game total wins a tie, then the closest margin.',
  total: 'Closest title-game total wins a tie. Still tied: shared rank.',
  none: 'A tie on points is a shared rank.',
});

export const MIN_ENTRIES = 1;
export const MAX_ENTRIES = 5;
export const MAX_ROUND_POINTS = 1000;

export const DEFAULT_RULES = Object.freeze({ maxEntries: 1, preset: 'standard', roundPoints: null, tiebreak: 'title' });

const isInt = (n) => typeof n === 'number' && Number.isInteger(n);

/**
 * Check a rules object against a shape. Accepts numbers or numeric strings (a form posts strings).
 * @returns {{ ok: true, rules } | { ok: false, reason: string, line: string }}
 */
export function validateRules(raw, shape) {
  const bad = (reason, line) => ({ ok: false, reason, line });
  const r = raw ?? {};
  const num = (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v);
  const maxEntries = num(r.maxEntries ?? r.max_entries ?? DEFAULT_RULES.maxEntries);
  if (!isInt(maxEntries) || maxEntries < MIN_ENTRIES || maxEntries > MAX_ENTRIES) return bad('bad_entries', `Entries per member: ${MIN_ENTRIES} to ${MAX_ENTRIES}.`);
  const preset = r.preset ?? r.scoring_preset ?? DEFAULT_RULES.preset;
  if (!PRESETS.includes(preset)) return bad('bad_preset', 'Pick one of the scoring options.');
  const tiebreak = r.tiebreak ?? DEFAULT_RULES.tiebreak;
  if (!TIEBREAKS.includes(tiebreak)) return bad('bad_tiebreak', 'Pick one of the tiebreak options.');
  let roundPoints = null;
  if (preset === 'custom') {
    const rp = r.roundPoints ?? r.round_points;
    const rounds = shape?.rounds?.length ?? 0;
    if (!Array.isArray(rp) || rp.length !== rounds) return bad('bad_points', `Enter points for all ${rounds} rounds.`);
    roundPoints = rp.map(num);
    if (!roundPoints.every((n) => isInt(n) && n >= 0 && n <= MAX_ROUND_POINTS)) return bad('bad_points', `Points per round: whole numbers, 0 to ${MAX_ROUND_POINTS}.`);
  }
  return { ok: true, rules: { maxEntries, preset, roundPoints, tiebreak } };
}

/** teamId -> seed, from the field (Map seed -> teamId). */
const seedsOf = (field) => new Map([...(field ?? new Map())].map(([seed, team]) => [String(team), Number(seed)]));

/**
 * @returns {(roundIndex: number, winnerTeamId: number|string) => number} the points a right pick earns
 */
export function pointsFor(rules, shape, field) {
  const r = rules ?? DEFAULT_RULES;
  const seedOf = seedsOf(field);
  const std = (ri) => shape.rounds[ri].points;
  const seed = (team) => seedOf.get(String(team)) ?? 0;
  switch (r.preset) {
    case 'upset': return (ri, team) => std(ri) + seed(team);
    case 'seedxround': return (ri, team) => seed(team) * (ri + 1);
    case 'flat': return () => 1;
    case 'custom': return (ri) => Number(r.roundPoints?.[ri] ?? 0);
    default: return (ri) => std(ri);
  }
}

/** The most a perfect bracket can earn under these rules, or null when it depends on who wins (upset, seed x round). */
export function perfectPoints(rules, shape) {
  const count = (ri) => shape.slots.filter((s) => s.round === ri).length;
  const per = (ri) => (rules?.preset === 'flat' ? 1 : rules?.preset === 'custom' ? Number(rules.roundPoints?.[ri] ?? 0)
    : rules?.preset === 'upset' || rules?.preset === 'seedxround' ? null : shape.rounds[ri].points);
  let sum = 0;
  for (let ri = 0; ri < shape.rounds.length; ri++) { const p = per(ri); if (p == null) return null; sum += p * count(ri); }
  return sum;
}

/** The scoring alone: "Standard", "Upset bonus", "Seed x round", "Flat 1", "Custom 5/10/20/40". */
export function scoringLabel(rules) {
  const r = rules ?? DEFAULT_RULES;
  if (r.preset === 'custom') return `Custom ${(r.roundPoints ?? []).join('/')}`;
  return r.preset === 'upset' ? 'Upset bonus' : r.preset === 'seedxround' ? 'Seed x round' : r.preset === 'flat' ? 'Flat 1' : 'Standard';
}

/** The league board's header: "Standard · 1 bracket each", "Upset bonus · 2 brackets each". */
export function rulesLabel(rules) {
  const n = Number((rules ?? DEFAULT_RULES).maxEntries ?? 1);
  return `${scoringLabel(rules)} · ${n} bracket${n === 1 ? '' : 's'} each`;
}

/** The tiebreak as a short sentence for the board header. */
export const tiebreakLabel = (rules) => TIEBREAK_LABEL[(rules ?? DEFAULT_RULES).tiebreak] ?? TIEBREAK_LABEL.title;
