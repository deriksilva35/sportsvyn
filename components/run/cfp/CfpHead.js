// components/run/cfp/CfpHead.js - the CFP screens' navy head: eyebrow, the
// PREVIEW pill on a preview round, the title, and the four tabs. PURE.

import Link from 'next/link';

export const CFP_TABS = Object.freeze([
  { key: 'five', label: 'Your five', href: '/run/cfp' },
  { key: 'live', label: 'Live', href: '/run/cfp/live' },
  { key: 'board', label: 'Board', href: '/run/cfp/board' },
  { key: 'how', label: 'How it works', href: '/run/cfp/how' },
]);

export default function CfpHead({ tab = 'five', title = 'The Run · CFP', sub = null, preview = false }) {
  return (
    <header className="cf-hd">
      <div className="cf-hd-top">
        <span className="cf-eb">THE RUN · CFP</span>
        {preview ? <span className="cf-pv" data-preview="1">PREVIEW</span> : null}
      </div>
      <h1 className="cf-title">{title}</h1>
      {sub ? <p className="cf-sub">{sub}</p> : null}
      <nav className="cf-tabs" aria-label="The Run · CFP">
        {CFP_TABS.map((t) => (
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
