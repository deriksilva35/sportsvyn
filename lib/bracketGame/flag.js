// lib/bracketGame/flag.js - THE BRACKET · CFP's switches. PURE, fail closed:
// only the exact word 'on' (any case, trimmed) counts - unset, 'off', 'true', '1' are OFF.
//   BRACKET_CFP=on         the pages open by link (off = 404 except the admin preview)
//   BRACKET_CFP_LOBBY=on   the Play card lists it (off until Derik says)
import { isAdminUser } from '../admin/gate.js';

const on = (v) => String(v ?? '').trim().toLowerCase() === 'on';
export const bracketCfpOn = (env = process.env) => on(env?.BRACKET_CFP);
export const bracketCfpLobbyOn = (env = process.env) => on(env?.BRACKET_CFP_LOBBY);

/**
 * Who may see / enter. Flag on: everyone sees, a signed-in reader enters. Off: only the admin account.
 * @returns {{ view: boolean, enter: boolean, mode: 'public'|'admin'|'closed' }}
 */
export function bracketAccess({ env = process.env, userId = null } = {}) {
  const signedIn = userId != null && String(userId).trim() !== '';
  if (bracketCfpOn(env)) return { view: true, enter: signedIn, mode: 'public' };
  if (signedIn && isAdminUser(userId)) return { view: true, enter: true, mode: 'admin' };
  return { view: false, enter: false, mode: 'closed' };
}
