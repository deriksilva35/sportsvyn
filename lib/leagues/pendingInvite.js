// lib/leagues/pendingInvite.js - THE INVITE SURVIVES SIGN-UP (join-roundtrip, 6 Dec). PURE, client-safe.
//
// The receipt: @sgogna10 was sent a Run CFP league's link, signed up, played CFB
// Pick'em and never joined. "Sign in to join" on /j/<key> already carries the
// invite through sign-in (callbackUrl -> the code form's router.push -> the
// age screen's `next` -> back to /j/<key>). What it cannot carry is a reader who
// leaves that tab and signs up some other way: the header's SIGN IN on another
// page, a fresh tab, the app.
//
// So /j/<key> also REMEMBERS the key, for a day, in a cookie
// (components/leagues/InviteRemember.js), and /age/check - which every new
// session passes through exactly once, whatever door it came in by - sends the
// reader to /j/<key> instead of wherever they were headed. Used once: the check
// clears it. Viewing /j/ signed in clears it too (they are on the page already).
//
// It never joins anybody. It brings the reader back to the page with the button.

import { parseInviteKey, invitePath } from './code.js';

export const PENDING_INVITE_COOKIE = 'sv_invite';
export const PENDING_INVITE_MAX_AGE = 24 * 60 * 60;

/**
 * Where a fresh session should land, given the cookie and where it was going.
 * -> { next, clear } : next is the path to send them to; clear says drop the cookie.
 */
export function pendingInviteNext(cookieValue, next) {
  if (cookieValue == null || cookieValue === '') return { next, clear: false };
  const key = parseInviteKey(cookieValue);
  if (!key) return { next, clear: true };
  // Already headed to an invite (the same tab's round trip): that one wins.
  if (typeof next === 'string' && next.startsWith('/j/')) return { next, clear: true };
  return { next: invitePath(key.value), clear: true };
}

/**
 * THE CHOICE TO JOIN (15 Dec): a second cookie, set ONLY by "Sign in to join" (/j/<key>/go), never by viewing the
 * page. sv_invite above brings a reader back to the button; this one means they already pressed it.
 */
export const JOIN_INTENT_COOKIE = 'sv_invite_join';

/**
 * AUTO-JOIN (15 Dec, Derik): a signed-in reader on /j/<key> whose browser carries the JOIN_INTENT_COOKIE FOR THAT
 * KEY pressed "Sign in to join" (/j/<key>/go) before signing in, so the join happens with no second tap. The cookie is first-party and set only by our own pages, so a crafted link
 * cannot join anybody: a /j link alone, with no cookie, still shows the button. PURE.
 */
export function autoJoinFor(cookieValue, keyValue) {
  const c = parseInviteKey(cookieValue ?? '');
  const k = parseInviteKey(keyValue ?? '');
  return !!(c && k && c.value === k.value);
}

/** The join route for a key: GET /j/<key>/join consumes the cookie and joins. */
export const autoJoinPath = (keyValue) => `${invitePath(keyValue)}/join`;
/** "Sign in to join": GET /j/<key>/go remembers the choice, then sends the reader to sign in. */
export const signInToJoinPath = (keyValue) => `${invitePath(keyValue)}/go`;

/** The Set-Cookie string the /j/ page's island writes (client side). */
export function pendingInviteCookie(keyValue, { secure = true } = {}) {
  const key = parseInviteKey(keyValue);
  if (!key) return null;
  return `${PENDING_INVITE_COOKIE}=${key.value}; Path=/; Max-Age=${PENDING_INVITE_MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export const clearPendingInviteCookie = () => `${PENDING_INVITE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
