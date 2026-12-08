// lib/bracketGame/names.js - the rules for a bracket's name. PURE (the browser form and the server share it).
//   1-30 characters after trim + whitespace collapse; no control characters or angle brackets;
//   passes the profanity / slur filter. Uniqueness (per player, per contest, any case) is the DB's.

import { isFilteredName } from '../text/nameFilter.js';

export const NAME_MAX = 30;
/** The name a bracket gets when its player never named it (a first save, an adopted single entry). */
export const DEFAULT_NAME = 'My bracket';

/**
 * The bracket name a board row or a tree header PRINTS ("handle · name"): only a name the player chose. A house
 * bracket never shows one (the house is one bracket per persona, marked "· house"), and the default
 * 'My bracket' is never printed - it says nothing the handle does not. -> string | null
 */
export const shownBracketName = (name, isHouse = false) => (isHouse === true || !name || name === DEFAULT_NAME ? null : name);
export const MAX_BRACKETS = 5;

export const NAME_LINES = Object.freeze({
  empty: 'Give your bracket a name.',
  too_long: `Names run up to ${NAME_MAX} characters.`,
  chars: 'Use letters, numbers and simple punctuation.',
  filtered: 'That name is not allowed. Pick another.',
  dup_name: 'You already have a bracket with that name.',
});

/** @returns {{ ok: true, name: string } | { ok: false, reason: string, line: string }} */
export function cleanBracketName(raw) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const bad = (reason) => ({ ok: false, reason, line: NAME_LINES[reason] });
  if (!name) return bad('empty');
  if ([...name].length > NAME_MAX) return bad('too_long');
  if (/[\u0000-\u001f\u007f<>]/.test(name)) return bad('chars');
  if (isFilteredName(name)) return bad('filtered');
  return { ok: true, name };
}
