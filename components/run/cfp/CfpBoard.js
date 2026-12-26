// components/run/cfp/CfpBoard.js - screen 4, the board: Sportsvyn (everyone)
// + each league and crew, + Start / Join, in one control; you / total / rounds-left tiles;
// the ranked rows with a column per round. PURE.
//
// THE HOUSE IS ON THE PUBLIC BOARD ONLY (Derik's ruling, 3 Dec): house personas play the
// Sportsvyn board, openly tagged, and never count for a prize. A private league is its
// members only - no house filler.

import Link from 'next/link';
import BoardsControl from '../../boards/BoardsControl.js';
import { lineupHref, boardRoundHref } from '../../../lib/run/lineupView.js';
import { youName, phoneRoundLine } from '../../../lib/boards/phoneRows.js';

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd']; const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};
const cell = (c) => (c == null ? '–' : c.kind === 'set' ? 'set' : c.kind === 'dnf' ? 'DNF' : c.points);

/**
 * @param rows      runLive()'s ranked rows ({ userId, handle, house, rank, points, rounds })
 * @param columns   [{ round, short }]
 * @param boards    buildBoardOptions() - the control's boards, each with the reader's rank
 * @param picked    the league in view, or null for Sportsvyn
 * @param roundsLeft rounds not yet settled
 * @param round      the round column picked (?round=), or null: row links open the lineup for it
 */
export default function CfpBoard({ rows = [], columns = [], boards = [], picked = null, viewerId = null, roundsLeft = 0, preview = false, practice = false, liveRound = null, round = null, base = '/run/cfp', sport = 'cfb', signinHref = '/signin', joinFirst = false }) {
  const me = rows.find((r) => String(r.userId) === String(viewerId)) ?? null;
  // A TEST run's heads are long ("TEST RD 1"): wider columns, however many there are.
  const gridVars = { '--cols': columns.length, '--cw': columns.some((c) => String(c.short).length > 4) ? '48px' : '38px' };
  const top = rows.slice(0, 50);
  const league = picked?.id ?? null;
  const shown = me && !top.includes(me) ? [...top, me] : top;
  return (
    <>
      <BoardsControl boards={boards} currentKey={picked ? `league-${picked.id}` : 'sportsvyn'} sport={sport} game="run"
        signedIn={viewerId != null} signinHref={signinHref} />

      <div className="cf-tiles">
        <div className="cf-tile you"><b>{me ? ordinal(me.rank) : '–'}</b><span>You</span></div>
        <div className="cf-tile"><b>{me ? me.points : '–'}</b><span>Total</span></div>
        <div className="cf-tile"><b>{roundsLeft}</b><span>Rounds left</span></div>
      </div>

      <div className="cf-sec">
        <h2>{picked ? picked.name : 'Sportsvyn'}</h2>
        <small>{rows.length} playing{preview ? (practice ? ' · practice, not counted' : ' · preview, not counted') : ''}</small>
      </div>
      <div className="cf-card" data-board-rows={rows.length}>
        <div className="cf-rk hd" style={gridVars}>
          <span>#</span><span>PLAYER</span>
          {columns.map((c) => (
            <span key={c.round} className={`c${round === c.round ? ' on' : ''}`}>
              <Link href={boardRoundHref({ base, round: c.round, league })} data-round-head={c.round}
                aria-label={`Open the ${c.label ?? c.short} lineups`} aria-current={round === c.round ? 'true' : undefined}>{c.short}</Link>
            </span>
          ))}
          <span className="t">TOTAL</span>
        </div>
        {shown.length ? shown.map((r) => (
          <div key={r.userId} className={`cf-rk${String(r.userId) === String(viewerId) ? ' you' : ''}`} style={gridVars} data-rank={r.rank} data-house={r.house ? '1' : '0'}>
            <Link className="cf-rk-go" data-lineup-link href={lineupHref({ base, entry: r.userId, round, league })}
              aria-label={`${String(r.userId) === String(viewerId) ? 'Your' : `${r.handle}'s`} lineup`} />
            <span className="n">{r.rank}</span>
            <span className="h"><span className="cf-rk-nm"><em>{String(r.userId) === String(viewerId) ? youName(r.handle) : r.handle}</em>{r.house ? <small> · house</small> : null}</span>
              {/* THE PHONE'S ROUND LINE (<600px): the columns, folded under the name. */}
              <small className="cf-rk-ph" data-round-line="1">{phoneRoundLine(columns, r.rounds)}</small>
              {String(r.userId) === String(viewerId) ? <Link className="cf-rk-six" data-your-six href={base}>Your six</Link> : null}</span>
            {columns.map((c) => (
              <span key={c.round} className={`c${liveRound === c.round && r.rounds?.[c.round]?.kind === 'live' ? ' live' : ''}`}>{cell(r.rounds?.[c.round])}</span>
            ))}
            <span className="t">{r.points}</span>
          </div>
        )) : <p className="cf-none">Nobody has set a six yet.</p>}
      </div>
      <p className="cf-note">Tap a name to open the live round and see any lineup. Tap a round to pick which one it opens to.</p>
      <p className="cf-note">
        {joinFirst ? 'One six per contest per round: this board ranks only the sixes entered in it. '
          : 'Every entry is on the Sportsvyn board automatically, and the same six scores in every league you are in. '}
        Private leagues are members only. House entries play only on the Sportsvyn board, are marked, and never count for prizes.{preview ? (practice ? ' Practice rounds never count toward anything.' : ' Preview rounds never count toward The Run totals.') : ''}
      </p>
    </>
  );
}
