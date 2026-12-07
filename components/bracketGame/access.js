// components/bracketGame/access.js - WHO MAY SEE THE BRACKET PAGES. PURE, FAIL CLOSED.
//
// BRACKET_CFP=on (the engine's bracketCfpOn) opens every page to anyone with the link; while it is
// off only the admin account gets in (the same admin preview the Run uses, app/run/cfp/gate.js),
// and everyone else gets the 404 a route that does not exist gives. The Play card is a separate,
// stricter switch (BRACKET_CFP_LOBBY, lib/games/playRegistry.js): open by link is not listed.

import { bracketCfpOn } from '../../lib/bracketGame/flag.js';
import { isAdminUser } from '../../lib/admin/gate.js';

export function bracketAccess({ env = process.env, userId = null } = {}) {
  const signedIn = userId != null && String(userId).trim() !== '';
  if (bracketCfpOn(env)) return { view: true, enter: signedIn, mode: 'public' };
  if (signedIn && isAdminUser(userId)) return { view: true, enter: true, mode: 'admin' };
  return { view: false, enter: false, mode: 'closed' };
}

/** BRACKET_CFP_LOBBY: only the exact word 'on', and only while the game itself is open. */
export const bracketLobbyOn = (env = process.env) =>
  bracketCfpOn(env) && String(env?.BRACKET_CFP_LOBBY ?? '').trim().toLowerCase() === 'on';
