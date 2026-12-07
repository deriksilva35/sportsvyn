// components/bracketGame/actions.js - the picker's one door to the server: app/actions/bracket.js saveBracket.
// (saveBracket takes ONE object, { picks, tiebreak }, and answers { ok, ... } or { ok: false, reason, line }.)
// Kept apart from BracketPicker so the component takes `save` as a prop (a test passes a stub) and a
// change to the action's signature is changed HERE only. The reply is { ok: true } or { ok: false, line }.

import { saveBracket } from '../../app/actions/bracket.js';

export async function saveBracketCall(picks, tb) {
  const r = await saveBracket({ picks, tiebreak: tb });
  return r?.ok ? { ok: true, ...r } : { ok: false, ...r, line: r?.line ?? r?.error ?? r?.reason ?? 'Could not save your bracket.' };
}
