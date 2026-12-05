// components/run/cfp/CfpBoard.js - screen 4, the board: Sportsvyn (everyone)
// + each private league + "Start a league"; you / total / rounds-left tiles;
// the ranked rows with a column per round. PURE.
//
// THE HOUSE IS ON THE PUBLIC BOARD ONLY (Derik's ruling, 3 Dec): house personas play the
// Sportsvyn board, openly tagged, and never count for a prize. A private league is its
// members only - no house filler.

import Link from 'next/link';
import CfpLeagueActions from './CfpLeagueActions.js';
import { chipLabel } from '../../../lib/leagues/scope.js';

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd']; const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};
const cell = (c) => (c == null ? '–' : c.kind === 'set' ? 'set' : c.kind === 'dnf' ? 'DNF' : c.points);

/**
 * @param rows      runLive()'s ranked rows ({ userId, handle, house, rank, points, rounds })
 * @param columns   [{ round, short }]
 * @param leagues   [{ id, name }]
 * @param picked    the league in view, or null for Sportsvyn
 * @param roundsLeft rounds not yet settled
 */
export default function CfpBoard({ rows = [], columns = [], leagues = [], picked = null, viewerId = null, roundsLeft = 0, preview = false, liveRound = null, base = '/run/cfp', sport = 'cfb', signinHref = '/signin' }) {
  const me = rows.find((r) => String(r.userId) === String(viewerId)) ?? null;
  // A TEST run's heads are long ("TEST RD 1"): wider columns, however many there are.
  const gridVars = { '--cols': columns.length, '--cw': columns.some((c) => String(c.short).length > 4) ? '48px' : '38px' };
  const top = rows.slice(0, 50);
  const shown = me && !top.includes(me) ? [...top, me] : top;
  return (
    <>
      {/* THE ACTIONS ARE OUT OF THE SCROLLING ROW (Derik, 3 Dec: desktop Safari clipped them after the
          5th league, with no cue): chips wrap on a wide screen and scroll with an edge fade on a phone;
          the action line under them (right-aligned beside them on a wide screen) is always visible. */}
      <div className="cf-chipbar">
        <div className="cf-chips-wrap">
          <div className="cf-chips" aria-label="Boards">
            <Link className={`cf-chip${picked ? '' : ' on'}`} href={`${base}/board`} data-board="sportsvyn">Sportsvyn</Link>
            {leagues.map((l) => (
              <Link key={l.id} className={`cf-chip${picked && String(picked.id) === String(l.id) ? ' on' : ''}`}
                href={`${base}/board?league=${l.id}`} data-board={`league-${l.id}`}>{chipLabel(l)}</Link>
            ))}
          </div>
        </div>
        <CfpLeagueActions sport={sport} signedIn={viewerId != null} signinHref={signinHref} />
      </div>

      <div className="cf-tiles">
        <div className="cf-tile you"><b>{me ? ordinal(me.rank) : '–'}</b><span>You</span></div>
        <div className="cf-tile"><b>{me ? me.points : '–'}</b><span>Total</span></div>
        <div className="cf-tile"><b>{roundsLeft}</b><span>Rounds left</span></div>
      </div>

      <div className="cf-sec">
        <h2>{picked ? picked.name : 'Sportsvyn'}</h2>
        <small>{rows.length} playing{preview ? ' · preview, not counted' : ''}</small>
      </div>
      <div className="cf-card" data-board-rows={rows.length}>
        <div className="cf-rk hd" style={gridVars}>
          <span>#</span><span>PLAYER</span>
          {columns.map((c) => <span key={c.round} className="c">{c.short}</span>)}
          <span className="t">TOTAL</span>
        </div>
        {shown.length ? shown.map((r) => (
          <div key={r.userId} className={`cf-rk${String(r.userId) === String(viewerId) ? ' you' : ''}`} style={gridVars} data-rank={r.rank} data-house={r.house ? '1' : '0'}>
            <span className="n">{r.rank}</span>
            <span className="h"><em>{String(r.userId) === String(viewerId) ? 'you' : r.handle}</em>{r.house ? <small> · house</small> : null}</span>
            {columns.map((c) => (
              <span key={c.round} className={`c${liveRound === c.round && r.rounds?.[c.round]?.kind === 'live' ? ' live' : ''}`}>{cell(r.rounds?.[c.round])}</span>
            ))}
            <span className="t">{r.points}</span>
          </div>
        )) : <p className="cf-none">Nobody has set a six yet.</p>}
      </div>
      <p className="cf-note">
        Every entry is on the Sportsvyn board automatically, and the same six scores in every league you are in.
        Private leagues are members only. House entries play only on the Sportsvyn board, are marked, and never count for prizes.{preview ? ' Preview rounds never count toward The Run totals.' : ''}
      </p>
    </>
  );
}
