// components/bracketGame/BracketViewToggle.js - YOUR BRACKET's "Picks | Bracket" toggle (7 Dec 2026).
// Two links, so the server renders the view and a reload keeps it: /bracket/cfp?view=picks shows the
// pick cards, ?view=bracket the reader's own tree (the /bracket/cfp/me view). With no ?view the
// default is Picks while fewer than all the games are saved, Bracket once every game is. PURE.

import Link from 'next/link';
import { viewHref } from '../../lib/bracketGame/hrefs.js';

export const VIEWS = Object.freeze(['picks', 'bracket']);
export const PICKS_HREF = '/bracket/cfp?view=picks';
export const BRACKET_HREF = '/bracket/cfp?view=bracket';
export { viewHref };

/** PURE. Which view to show: an explicit ?view wins; else Picks while made < total, Bracket once complete. */
export function viewFor(made, total, param = null) {
  const p = Array.isArray(param) ? param[0] : param;
  if (VIEWS.includes(p)) return p;
  return total > 0 && made >= total ? 'bracket' : 'picks';
}

export default function BracketViewToggle({ view = 'picks', entryId = null }) {
  return (
    <nav className="bk-chips bk-vt" aria-label="Your bracket view" data-view-toggle={view}>
      <Link className="bk-chip" href={viewHref('picks', entryId)} aria-current={view === 'picks' ? 'page' : undefined} data-view="picks">Picks</Link>
      <Link className="bk-chip" href={viewHref('bracket', entryId)} aria-current={view === 'bracket' ? 'page' : undefined} data-view="bracket">Bracket</Link>
    </nav>
  );
}
