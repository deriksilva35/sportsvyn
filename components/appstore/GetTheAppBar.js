'use client';

// components/appstore/GetTheAppBar.js - the slim "Get the app" bar above the header on phone-width
// web pages (15 Dec). Every rule is lib/appBar.js appBarDecision; this reads the browser's side of
// it (UA, cookie, path, the 14-day dismissal) and renders the bar IN FLOW, so it pushes the page
// down rather than covering it.
//
// CLIENT-ONLY, ON PURPOSE (the root layout's rule - see AppTabBar): reading the shell cookie on the
// server here would make every page dynamic. The server snapshot is "hidden", so the SSR HTML never
// carries the bar and the app shell can never flash it.

import { useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { appBarDecision, APP_BAR_DISMISS_KEY, APP_BAR_COPY } from '@/lib/appBar';
import './app-bar.css';

const EVT = 'sv:app-bar-dismissed';
function subscribe(on) {
  window.addEventListener('storage', on);
  window.addEventListener(EVT, on);
  return () => { window.removeEventListener('storage', on); window.removeEventListener(EVT, on); };
}
function readDismissed() {
  try {
    return window.localStorage.getItem(APP_BAR_DISMISS_KEY);
  } catch (e) {
    console.warn('[app-bar] storage read', e?.message);
    return null;
  }
}
const SERVER = '__server__';

export default function GetTheAppBar({ iosUrl = null, androidUrl = null }) {
  const path = usePathname();
  const dismissedAt = useSyncExternalStore(subscribe, readDismissed, () => SERVER);
  if (dismissedAt === SERVER) return null;
  const d = appBarDecision({ ua: navigator.userAgent, cookie: document.cookie, path, iosUrl, androidUrl, dismissedAt });
  if (!d.show) return null;

  function dismiss() {
    try {
      window.localStorage.setItem(APP_BAR_DISMISS_KEY, String(Date.now()));
    } catch (e) {
      console.warn('[app-bar] storage write', e?.message);
    }
    window.dispatchEvent(new Event(EVT));
  }

  return (
    <div className="svab" role="region" aria-label="Get the app" data-app-bar={d.platform}>
      <span className="svab-line">{APP_BAR_COPY.line}</span>
      <a className="svab-cta" href={d.url} target="_blank" rel="noopener noreferrer" data-app-bar-cta>{APP_BAR_COPY.cta}</a>
      <button type="button" className="svab-x" aria-label={APP_BAR_COPY.dismiss} onClick={dismiss} data-app-bar-dismiss>&times;</button>
    </div>
  );
}
