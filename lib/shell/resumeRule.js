// lib/shell/resumeRule.js - where an app ACTIVATION lands, as a value. PURE.
//
// The ruling: the app opens on GAMES. The /app 307 covers the document-load
// path; this rule covers the OTHER way an app "opens" - iOS handing back a
// webview that never reloaded. Somebody who flipped to Messages mid-pick gets
// their room back; somebody returning after lunch gets the tabs, not
// whatever screen they abandoned.
//
// PRECEDENCE, in order, each earning its place:
//   1. A push-tap deep link wins outright - the reader chose a destination.
//   2. A LIVE TRACKER ROOM is never interrupted, regardless of gap: draft
//      night at a real table is sacred, and the room can idle for an hour
//      between picks. (A mock has no such shield - its road back is the
//      DRAFT IN PROGRESS resume card on /sim, which already exists.)
//   3. No recorded background time = cold start (fresh webview process, or
//      WKWebView restoration that bypassed /app) -> go home. This is the
//      belt to the 307's suspenders.
//   4. Under the threshold -> stay put. At or over -> home.
//   5. Already home -> nothing; a redirect to where you stand is jank.

export const STALE_MS = 5 * 60 * 1000;

/**
 * THE LINKS THE APP CLAIMS AS DESTINATIONS (lib/aasa.js CLAIMS, minus /sim, /games and /daily, which are home
 * or a tab). A document standing on one of these was OPENED FROM A LINK - an invite in Messages, a game shared
 * in a chat - so it carries no background stamp and would read as a cold start. It is never sent to Games
 * (15 Dec: Derik's own invite link landed on /games).
 */
export const DEEP_LINK_PREFIXES = Object.freeze(['/j/', '/nfl/game/', '/cfb/game/']);
export const isDeepLinkPath = (pathname = '') => DEEP_LINK_PREFIXES.some((p) => String(pathname).startsWith(p));

/**
 * @param {object}  a
 * @param {number|null} a.gapMs   ms since backgrounding; null = no record
 * @param {string|null} a.dataTab the room's declared tab (RoomScope's
 *                                data-tab) - 'tracker' shields the room
 * @param {boolean} a.deepLinkPending a push tap already chose a destination
 * @param {string}  a.pathname    where the webview currently stands
 * @param {boolean} a.redirected  this document arrived through an HTTP redirect (navigation timing)
 * @returns {'/games'|null} navigate, or leave the reader where they are
 */
export function resumeDecision({ gapMs = null, dataTab = null, deepLinkPending = false, pathname = '', redirected = false } = {}) {
  if (deepLinkPending) return null;
  if (dataTab === 'tracker') return null;
  // THE SIGN-IN SURFACE IS EXEMPT: mount now evaluates on every document, and
  // a signed-out reader ON /signin has no stamp - the cold-start branch would
  // yank them off the form mid-OTP into the guard's bounce. Sign-in completes
  // to /games via callbackUrl already; this rule has no business there.
  if (String(pathname).startsWith('/signin')) return null;
  // A LINK THE READER OPENED is where they meant to be, at any gap (DEEP_LINK_PREFIXES).
  if (isDeepLinkPath(pathname)) return null;
  // ...and so is where the server FORWARDED that link: a cold start whose document arrived through a redirect
  // (an owner's /j/<token> -> his league's board) was opened from a link too. A plain cold start still goes home.
  if (gapMs == null && redirected) return null;
  const home = pathname === '/games' || String(pathname).startsWith('/games?');
  if (gapMs == null) return home ? null : '/games';   // cold start
  if (gapMs < STALE_MS) return null;                  // fresh - resume in place
  return home ? null : '/games';
}

/**
 * A URL the app was opened with (Capacitor App appUrlOpen / getLaunchUrl) -> the in-app path to show, or null.
 * Only sportsvyn.com (and www); never the native start URL (/sim?shell=...), which proxy.js already answers
 * with Games. PURE.
 */
export function linkPathOf(url) {
  let u;
  try { u = new URL(String(url ?? '')); } catch { return null; }
  if (u.protocol !== 'https:' || !/^(www\.)?sportsvyn\.com$/i.test(u.hostname)) return null;
  if (u.pathname === '/sim' || u.pathname === '/' || u.pathname === '') return null;
  return `${u.pathname}${u.search}`;
}
