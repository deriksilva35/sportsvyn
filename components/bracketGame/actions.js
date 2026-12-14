// components/bracketGame/actions.js - the bracket components' one door to the server: app/actions/bracket.js.
// Every reply is { ok: true, ... } or { ok: false, line }. Kept apart from the components so each takes its
// calls as props (a test passes stubs) and a change to an action's signature is changed HERE only. The
// namespace import is deliberate: a test that stubs only some actions still loads this file.

import * as A from '../../app/actions/bracket.js';

const FAIL = 'Something went wrong. Try again.';
const wrap = async (fn, ...args) => {
  const r = await (typeof fn === 'function' ? fn(...args) : Promise.resolve({ ok: false, line: FAIL }));
  return r?.ok ? { ok: true, ...r } : { ok: false, ...r, line: r?.line ?? r?.error ?? FAIL };
};

export async function saveBracketCall(picks, tb, entryId = null) {
  const r = await wrap(A.saveBracket, entryId == null ? { picks, tiebreak: tb } : { picks, tiebreak: tb, entryId });
  return r.ok ? r : { ...r, line: r.line === FAIL ? 'Could not save your bracket.' : r.line };
}

export const bracketActions = Object.freeze({
  create: (name) => wrap(A.createBracket, { name }),
  rename: (entryId, name) => wrap(A.renameBracket, { entryId, name }),
  remove: (entryId) => wrap(A.deleteBracket, { entryId }),
  makePrimary: (entryId) => wrap(A.setPrimaryBracket, { entryId }),
});

export const contestActions = Object.freeze({
  enter: (input) => wrap(A.enterBracketContest, input),
  change: (entryId, add = [], remove = []) => wrap(A.changeBracketContests, { entryId, add, remove }),
});

export const leagueBracketActions = Object.freeze({
  saveRules: (leagueId, rules) => wrap(A.saveLeagueBracketRules, { leagueId, rules }),
  saveEntries: (leagueId, entryIds) => wrap(A.saveLeagueBracketEntries, { leagueId, entryIds }),
});
