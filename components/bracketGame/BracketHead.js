// components/bracketGame/BracketHead.js - the navy head every Bracket screen opens with: the
// THE BRACKET · CFP pill, the title, a sub line and the three tabs. It wears the Run's head
// (cf-hd / cf-tab, app/run/cfp/cfp.css) so the two games read as one family. PURE.

import Link from 'next/link';

export const BASE = '/bracket/cfp';
export const EYEBROW = 'THE BRACKET · CFP';
export const TABS = Object.freeze([
  { key: 'bracket', label: 'Your bracket', href: BASE },
  { key: 'board', label: 'Board', href: `${BASE}/board` },
  { key: 'how', label: 'How it works', href: `${BASE}/how` },
]);

/** round-chip / column words for the shape's round keys; a shape this does not know falls back to its own short/label */
export const ROUND_WORDS = Object.freeze({
  first_round: 'First round', quarterfinal: 'Quarters', semifinal: 'Semis', final: 'Title',
});
export const roundWord = (r) => ROUND_WORDS[r?.key] ?? r?.short ?? r?.label ?? '';

// ADMIN ONLY: BRACKET_CFP is off and the admin is reading. The contest is the real one and every
// bracket in it counts; the badge says only that nobody else can open the page yet.
export default function BracketHead({ tab = 'bracket', title, sub = null, adminOnly = false, children = null }) {
  return (
    <header className="cf-hd" data-bracket-head="1">
      <div className="cf-hd-top">
        <span className="cf-eb">{EYEBROW}</span>
        {adminOnly ? <span className="cf-pv" data-admin-only="1" title="Not listed yet: only the admin can open this page">ADMIN ONLY</span> : null}
      </div>
      <h1 className="cf-title">{title}</h1>
      {sub ? <p className="cf-sub">{sub}</p> : null}
      {children}
      <nav className="cf-tabs" aria-label="The Bracket">
        {TABS.map((t) => (
          <Link key={t.key} href={t.href} className={`cf-tab${t.key === tab ? ' on' : ''}`}
            aria-current={t.key === tab ? 'page' : undefined}>{t.label}</Link>
        ))}
      </nav>
    </header>
  );
}
