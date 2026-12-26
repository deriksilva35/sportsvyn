// components/run/cfp/CfpHead.js - the CFP screens' navy head: eyebrow, the
// PREVIEW pill on a preview round, the title, and the four tabs. PURE.

import Link from 'next/link';
import { PRACTICE_TAG, PREVIEW_TAG } from '@/lib/run/practice';
import { screenOf } from '@/lib/run/footballScreens';

// THE TABS, FOR ANY FOOTBALL SPORT: the CFP's own list below is `tabsFor('cfb')`: Your six, Live, Board,
// BRACKET, How it works. The NFL's is the same minus Bracket (no bracket shape for it) under /run/nfl.
// The row scrolls sideways at phone width (.cf-tabs) and never wraps.
export const tabsFor = (sport = 'cfb') => {
  const base = screenOf(sport).base;
  return [
    { key: 'five', label: 'Your six', href: base },
    { key: 'live', label: 'Live', href: `${base}/live` },
    { key: 'board', label: 'Board', href: `${base}/board` },
    ...(sport === 'cfb' ? [{ key: 'bracket', label: 'Bracket', href: `${base}/bracket` }] : []),
    { key: 'how', label: 'How it works', href: `${base}/how` },
  ];
};
export const CFP_TABS = Object.freeze(tabsFor('cfb'));

export default function CfpHead({ tab = 'five', title = null, sub = null, preview = false, practice = false, sport = 'cfb' }) {
  const sc = screenOf(sport);
  return (
    <header className="cf-hd">
      <div className="cf-hd-top">
        <span className="cf-eb">{sc.eyebrow}</span>
        {preview ? <span className="cf-pv" data-preview="1">{practice ? PRACTICE_TAG : PREVIEW_TAG}</span> : null}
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

/**
 * The four rounds: RD1 / QF / SEMIS / FINAL with their dates. With `hrefFor` each chip is a link (the CFP's
 * Your six and Bracket tab pick a round by it) and `selected` marks the one in view.
 */
export function RoundStrip({ strip = [], hrefFor = null, selected = null }) {
  return (
    <div className="cf-strip" aria-label="Rounds">
      {strip.map((r) => {
        const cls = `cf-rd ${r.state}${selected === r.round ? ' sel' : ''}`;
        const body = <><b>{r.short}</b><span>{r.dates}</span></>;
        return hrefFor
          ? <Link key={r.round} href={hrefFor(r.round)} className={cls} data-round={r.round} data-state={r.state}
              data-selected={selected === r.round ? '1' : undefined} aria-current={selected === r.round ? 'true' : undefined}>{body}</Link>
          : <div key={r.round} className={cls} data-round={r.round} data-state={r.state}>{body}</div>;
      })}
    </div>
  );
}

/** A status badge (Q / OUT / OPTED OUT); nothing for an active player. */
export function StatusBadge({ badge = null }) {
  if (!badge) return null;
  return <span className={`cf-badge ${badge.status}`} data-status={badge.status}>{badge.label}</span>;
}
