// crew/lib/lobbyProbe.mjs - lobby-probe: does the lobby render for a signed-in reader (3 Nov outage).
//
// GET / as the crew probe account (users.is_probe, scripts/crew-probe-account.mjs) with its long-lived
// session token from <secrets>/probe.token, then read the two machine markers the lobby renders
// (components/games/LobbyMain.js, components/games/LobbyHealth.js, lib/games/lobbySection.js):
//   data-sv-lobby-error                 the whole-lobby "having a moment" state (lobbyV3 itself threw)
//   data-sv-lobby-health data-modules data-hidden data-hidden-names data-signed-in
//                                       how many modules ran and which were hidden by an error
// No arguments. Read only: one GET, no write, nothing stored. Never prints the token or the cookie.
//
// THE COOKIES. Auth.js database sessions: `__Secure-authjs.session-token` on https, `authjs.session-token` on
// http (lib/auth/ageGate.js SESSION_COOKIES). The proxy also sends a signed-in page navigation without the
// per-session age marker (`sv_age`, lib/auth/ageCookie.js: sha256("sv-age:" + token)[0..32]) through /age/check
// first, so the probe sends that marker too (it is a router, not the gate; the probe account has a date of birth).
//
// OUTCOMES (the SUMMARY is `lobby-probe status=<ok|regression|error> modules=N hidden=N reason=...`):
//   exit 0 ok            200, marker present, signed-in, hidden=0, no error state
//   exit 1 regression    reason=error_page | hidden:<name,name> | no_marker | http_<5xx>
// TOKEN EXPIRY (CrewOS probe-expiry spec, 1 Dec 2026, after the token lapsed and the probe could only fail).
// The expiry is read from the NON-SECRET sidecar <secrets>/probe.token.expires (one ISO date, written by
// `scripts/crew-probe-account.mjs --print-expiry`), never from the token, and checked BEFORE any request:
// no network call is made to learn it. days_left = UTC calendar days from today to that date.
//   > 30 days      the lobby result as below, plus `token_expires=<YYYY-MM-DD> days_left=<n>`
//   1..30 days     an ok lobby reads `status=warn reason=token_expiring token_expires=.. days_left=<n>
//                  token_days_left=<n> warn=expiring fingerprint=probe-token-expiring`, exit 0
//   0 or past      `status=error reason=token_expired token_expires=.. days_left=<n>`, exit 2, nothing fetched
//   no sidecar     an ok lobby reads `status=warn reason=token_expiry_unknown ... warn=expiry_unknown
//                  fingerprint=probe-token-expiry-unknown`, exit 0
// A lobby regression (exit 1) is reported as before and carries the token fields; a warn never hides it.
// The fingerprint is fixed so the Spotter files ONE NEEDS DERIK card, not one per run.
//   exit 2 setup error   auth:probe.token (no/empty token, session expired or revoked, redirect to sign-in/age),
//                        timeout:<host>, unreachable:<host>, not_found:args
import { createHash } from 'node:crypto';
import { parseArgs, readToken, readExpirySidecar, rememberSecret, SetupError, networkError, statusError, HTTP_TIMEOUT_MS } from './common.mjs';

export const DEFAULT_URL = 'https://sportsvyn.com/';
const TOKEN_FILE = 'probe.token';
export const EXPIRY_FILE = 'probe.token.expires';
export const WARN_DAYS = 30;
const DAY_MS = 86_400_000;
const UA = 'sportsvyn-crew-lobby-probe/1'; // must NOT contain the native shell's UA token

const hostOf = (url) => { try { return new URL(url).host; } catch { return 'unknown'; } };

/** The per-session age marker, as lib/auth/ageCookie.js computes it (kept in step by lobbyProbe.test.mjs). */
export function ageMarker(token) {
  return createHash('sha256').update(`sv-age:${token}`).digest('hex').slice(0, 32);
}

/** The Cookie header for this URL's scheme. */
export function cookieHeader(url, token) {
  const secure = new URL(url).protocol === 'https:';
  return `${secure ? '__Secure-' : ''}authjs.session-token=${token}; sv_age=${ageMarker(token)}`;
}

/** The open tag (as text) of the first element carrying `attr`, or null. Attribute names only inside a tag. */
function tagWith(html, attr) {
  const m = new RegExp(`<[a-zA-Z][^>]*\\s${attr}(?=[\\s=/>])[^>]*>`).exec(html);
  return m ? m[0] : null;
}
const attrOf = (tag, name) => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? m[1] : null;
};

/** PURE. html -> { error, marker: null | { modules, hidden, names, signedIn } }. */
export function readMarkers(html) {
  const error = tagWith(html, 'data-sv-lobby-error') != null;
  const tag = tagWith(html, 'data-sv-lobby-health');
  if (!tag) return { error, marker: null };
  const num = (n) => { const v = Number(attrOf(tag, n)); return Number.isInteger(v) && v >= 0 ? v : null; };
  const names = (attrOf(tag, 'data-hidden-names') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const modules = num('data-modules');
  const hidden = num('data-hidden');
  if (modules == null || hidden == null) return { error, marker: null };
  return { error, marker: { modules, hidden: Math.max(hidden, names.length), names, signedIn: attrOf(tag, 'data-signed-in') === '1' } };
}

const regression = (reason, extra = {}, lines = [], tok = null) => ({
  lines, summary: { status: 'regression', modules: extra.modules ?? '-', hidden: extra.hidden ?? '-', reason, ...(tok?.fields ?? {}) }, code: 1,
});

const utcDay = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** PURE. UTC calendar days from `now` to the expiry date 'YYYY-MM-DD', or null when unknown. */
export function daysLeft(expires, now = new Date()) {
  if (!expires || !/^\d{4}-\d\d-\d\d$/.test(expires)) return null;
  const t = Date.parse(`${expires}T00:00:00Z`);
  return Number.isFinite(t) ? Math.round((t - utcDay(new Date(now))) / DAY_MS) : null;
}

/** PURE. The token's state from its sidecar date: { state: ok|warn|expired|unknown, fields } for the SUMMARY. */
export function tokenState(expires, now = new Date(), warnDays = WARN_DAYS) {
  const d = daysLeft(expires, now);
  if (d == null) {
    return { state: 'unknown', reason: 'token_expiry_unknown',
      fields: { token_expires: '-', days_left: '-' },
      warnFields: { warn: 'expiry_unknown', fingerprint: 'probe-token-expiry-unknown' } };
  }
  const fields = { token_expires: expires, days_left: d };
  if (d <= 0) return { state: 'expired', reason: 'token_expired', fields };
  if (d <= warnDays) {
    return { state: 'warn', reason: 'token_expiring', fields,
      warnFields: { token_days_left: d, warn: 'expiring', fingerprint: 'probe-token-expiring' } };
  }
  return { state: 'ok', fields };
}

export async function main({ argv, env, now = new Date() }) {
  parseArgs(argv, []);
  // The expiry first, from the sidecar alone: an expired token is reported without a request.
  const tok = tokenState(readExpirySidecar(EXPIRY_FILE, env), now);
  if (tok.state === 'expired') {
    return { lines: [`lobby: probe.token expired ${tok.fields.token_expires}: re-mint it (crew/README.md, lobby-probe)`],
      summary: { status: 'error', modules: '-', hidden: '-', reason: 'token_expired', ...tok.fields }, code: 2 };
  }
  const token = readToken(TOKEN_FILE, env);
  if (!token) throw new SetupError('probe.token is missing or empty (secrets dir)', 'auth', TOKEN_FILE);
  const url = env.CREW_PROBE_URL || DEFAULT_URL;
  if (!/^https?:\/\//i.test(url)) throw new SetupError('CREW_PROBE_URL must be http(s)', 'not_found', 'args');
  const host = hostOf(url);
  const cookie = cookieHeader(url, token);
  rememberSecret(cookie);
  rememberSecret(ageMarker(token));

  let status; let html;
  try {
    const res = await fetch(url, {
      method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      headers: { cookie, 'user-agent': UA, accept: 'text/html', 'cache-control': 'no-cache' },
    });
    status = res.status;
    html = status >= 300 && status < 400 ? '' : await res.text(); // inside the try: the timeout can fire mid-body
    if (status >= 300 && status < 400) {
      const loc = res.headers.get('location') ?? '';
      if (/\/signin|\/age(\/|\?|$)/.test(loc)) throw new SetupError('session not accepted (redirect to sign-in / age screen)', 'auth', TOKEN_FILE);
      throw new SetupError(`unexpected redirect (HTTP ${status})`, 'unreachable', host);
    }
  } catch (e) {
    throw e instanceof SetupError ? e : networkError(e, 'lobby request', host);
  }

  if (status >= 500) return regression(`http_${status}`, {}, [], tok);
  if (status !== 200) throw statusError(status, 'lobby request', host);

  const { error, marker } = readMarkers(html);
  if (error) return regression('error_page', marker ? { modules: marker.modules, hidden: marker.hidden } : {}, ['lobby: whole-lobby error state is showing'], tok);
  if (!marker) return regression('no_marker', {}, ['lobby: 200 but no data-sv-lobby-health marker in the page'], tok);
  if (!marker.signedIn) throw new SetupError('lobby rendered signed out: probe.token is expired or revoked', 'auth', TOKEN_FILE);
  if (marker.hidden > 0) {
    const lines = marker.names.map((n) => `lobby: module hidden by error: ${n}`);
    const reason = `hidden:${marker.names.length ? marker.names.join(',') : 'unnamed'}`;
    return regression(reason, { modules: marker.modules, hidden: marker.hidden }, lines, tok);
  }
  const base = { modules: marker.modules, hidden: 0 };
  if (tok.state === 'ok') return { lines: [], summary: { status: 'ok', ...base, reason: '-', ...tok.fields }, code: 0 };
  const line = tok.state === 'warn'
    ? `lobby: probe.token expires ${tok.fields.token_expires} (${tok.fields.days_left} days): re-mint it (crew/README.md, lobby-probe)`
    : `lobby: ${EXPIRY_FILE} is missing, empty or not a date: write it with scripts/crew-probe-account.mjs --print-expiry (crew/README.md)`;
  return { lines: [line], summary: { status: 'warn', ...base, reason: tok.reason, ...tok.fields, ...tok.warnFields }, code: 0 };
}
