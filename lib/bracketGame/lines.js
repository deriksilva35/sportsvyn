// lib/bracketGame/lines.js - the join step's two sentences (PURE: a client component and the server both import it).

import { MAX_BRACKETS } from './names.js';

/** Said when a league entry could not also go to the Sportsvyn contest: it is full. */
export const svFullLine = (cap = MAX_BRACKETS) => `Your Sportsvyn contest is full (${cap} brackets), so this one counts in the league only.`;

/** The one line every join step carries (14 Dec: every league entry also counts in the Sportsvyn contest). */
export const COUNTS_LINE = 'Counts on the Sportsvyn board too · earns coins';
