// components/run/cfp/CfpHead.js - the CFP screens' navy head: eyebrow, the
// PREVIEW pill on a preview round, the title, and the four tabs. PURE.

import Link from 'next/link';
import { screenOf } from '@/lib/run/footballScreens';

// THE TABS, FOR ANY FOOTBALL SPORT: the CFP's own list below is `tabsFor('cfb')`;
// the NFL's is the same four under /run/nfl.
export const tabsFor = (sport = 'cfb') => {
  const base = screenOf(sport).base;
  return [
    { key: 'five', label: 'Your five', href: base },
    { key: 'live', label: 'Live', href: `${base}/live` },
    { key: 'board', label: 'Board', href: `${base}/board` },
    { key: 'how', label: 'How it works', href: `${base}/how` },
  ];
};
export const CFP_TABS = Object.freeze(tabsFor('cfb'));

export default function CfpHead({ tab = 'five', title = null, sub = null, preview = false, sport = 'cfb' }) {
  const sc = screenOf(sport);
  return (
    <header className="cf-hd">
      <div className="cf-hd-top">
        <span className="cf-eb">{sc.eyebrow}</span>
        {preview ? <span className="cf-pv" data-preview="1">PREVIEW</span> : null}
      </div>
      <h1 className="cf-title">{title ?? sc.name}</h1>
      {sub ? <p className="cf-sub">{sub}</p> : null}
      <nav className="cf-tabs" aria-label={sc.name}>
        {tabsFor(sport).map((t) => (
          <Link key={t.key} href={t.href} className={`cf-tab${t.key === tab ? ' on' : ''}`}
            aria-current={t.key === tab ? 'page' : undefined}>{t.label}</Link>
        ))}
      </nav>
    </header>
  );
}

/** The four rounds: RD1 / QF / SEMIS / FINAL with their dates. */
export function RoundStrip({ strip = [] }) {
  return (
    <div className="cf-strip" aria-label="Rounds">
      {strip.map((r) => (
        <div key={r.round} className={`cf-rd ${r.state}`} data-round={r.round} data-state={r.state}>
          <b>{r.short}</b><span>{r.dates}</span>
        </div>
      ))}
    </div>
  );
}

/** A status badge (Q / OUT / OPTED OUT); nothing for an active player. */
export function StatusBadge({ badge = null }) {
  if (!badge) return null;
  return <span className={`cf-badge ${badge.status}`} data-status={badge.status}>{badge.label}</span>;
}
