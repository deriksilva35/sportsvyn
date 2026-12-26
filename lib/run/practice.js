// lib/run/practice.js - PRACTICE ROUNDS (Derik, 26 Dec). PURE.
//
// A football preview round that belongs to a NAMED test run (meta.preview_set, lib/run/previewSet.js)
// is public as a practice game: "NFL TEST WK 17 / WK 18". Everything that says "preview" says
// "Practice" for these, and they mint no coins and count toward nothing. The old unnamed TEST run
// (263/264) and every MLB preview keep today's words.

import { previewSetOf } from './previewSet.js';

export const PRACTICE_TAG = 'PRACTICE';
export const PREVIEW_TAG = 'PREVIEW';

/** A preview round with a named set. */
export const isPracticeRound = (contest) => contest?.meta?.preview === true && previewSetOf(contest) !== '';

/** The pill on the screens' head: PRACTICE for a practice round, PREVIEW for any other preview, null otherwise. */
export const roundTag = (contest) => (isPracticeRound(contest) ? PRACTICE_TAG : contest?.meta?.preview === true ? PREVIEW_TAG : null);

/** "TEST WK 17" -> "WK 17 · Practice" (short enough for a chip at 390px). */
export const practiceShort = (label) => `${String(label ?? '').replace(/^TEST\s+/i, '').trim()} · Practice`;
