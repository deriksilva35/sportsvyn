// lib/appBar.js - the slim "Get the app" bar at the top of phone-width WEB pages (15 Dec).
//
// PURE (no React, no next/*, no DB): the client bar and a node test read the same answer.
// The inline banner (lib/appBanner.js, components/appstore/AppBanner.js) is a different
// surface; this module reuses its App Store URL check and shares nothing else.
//
// THE RULES, in the order they are checked:
//   1. NEVER IN THE APP. The shell is the sv_shell=sim-app cookie or the container's UA token
//      (lib/shell/constants.js) - the same two marks proxy.js and the shell bars read.
//   2. NOT on sign-in, on /j/ invite pages (a member is redirected off /j, so /j is always
//      "before join") or on the email unsubscribe pages.
//   3. A PHONE: iPhone/iPod -> the App Store link. Android -> only if an Android app exists
//      (ANDROID_APP_URL, a play.google.com listing); there is none today, so Android sees nothing.
//      Anything else (desktop, iPad, a desktop browser made narrow) sees nothing.
//   4. NOT DISMISSED in the last 14 days.
// Phone WIDTH is the stylesheet's job (app-bar.css shows it below 600px only).

import { SHELL_COOKIE, SHELL_VALUE, SHELL_UA_TOKEN } from './shell/constants.js';
import { normalizeAppStoreUrl } from './appBanner.js';

export const APP_BAR_DISMISS_KEY = 'sv_app_bar_dismissed_at';
export const APP_BAR_SNOOZE_DAYS = 14;
export const ANDROID_APP_URL_ENV = 'ANDROID_APP_URL';
export const APP_BAR_COPY = Object.freeze({ line: 'Sportsvyn is better in the app', cta: 'Get the app', dismiss: 'Dismiss' });

const HIDDEN_PREFIXES = ['/signin', '/j/', '/unsubscribe', '/email/unsubscribe', '/api/'];

/** A Google Play listing, https only; anything else is null (no Android bar). */
export function normalizeAndroidUrl(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && u.hostname.toLowerCase() === 'play.google.com' ? u.toString() : null;
  } catch {
    return null;
  }
}

export const androidAppUrl = (env = process.env) => normalizeAndroidUrl(env?.[ANDROID_APP_URL_ENV]);

/** 'ios' | 'android' | null - phones only. */
export function phonePlatform(ua = '') {
  const s = String(ua);
  if (/iPhone|iPod/.test(s)) return 'ios';
  if (/Android/.test(s) && /Mobile/.test(s)) return 'android';
  return null;
}

/** Is this the iOS app shell? The UA token, or the shell cookie in a document.cookie string. */
export function isShellClient({ ua = '', cookie = '' } = {}) {
  if (String(ua).includes(SHELL_UA_TOKEN)) return true;
  return String(cookie).split(';').some((c) => c.trim() === `${SHELL_COOKIE}=${SHELL_VALUE}`);
}

export function hiddenPath(path = '/') {
  const p = String(path || '/');
  return HIDDEN_PREFIXES.some((x) => p === x.replace(/\/$/, '') || p.startsWith(x));
}

/** Dismissed less than 14 days ago? `at` is the stored epoch-ms string (or anything unparseable). */
export function snoozed(at, now = Date.now()) {
  const t = Number(at);
  if (!Number.isFinite(t) || t <= 0) return false;
  return now - t < APP_BAR_SNOOZE_DAYS * 86_400_000 && now >= t - 60_000;
}

/** The whole decision. -> { show: false } | { show: true, url, platform } */
export function appBarDecision({ ua = '', cookie = '', path = '/', iosUrl = null, androidUrl = null, dismissedAt = null, now = Date.now() } = {}) {
  if (isShellClient({ ua, cookie })) return { show: false, why: 'shell' };
  if (hiddenPath(path)) return { show: false, why: 'path' };
  const platform = phonePlatform(ua);
  const url = platform === 'ios' ? normalizeAppStoreUrl(iosUrl) : platform === 'android' ? normalizeAndroidUrl(androidUrl) : null;
  if (!url) return { show: false, why: platform ? 'no-app' : 'not-phone' };
  if (snoozed(dismissedAt, now)) return { show: false, why: 'dismissed' };
  return { show: true, url, platform };
}
