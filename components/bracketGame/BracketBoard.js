// components/bracketGame/BracketBoard.js - /bracket/cfp/board: the YOUR BOARDS control (the Run's,
// components/boards/BoardsControl.js), the YOU / POINTS / BEST POSSIBLE tiles and the table
// #, PLAYER, CHAMP, PTS, MAX. PURE.
//
// WHAT THE ROW SHOWS IS WHAT THE SERVER SENT. A row's `guess` ("31-24 · 55") is present only when
// the server let this reader see it (their own before the lock, everyone's after), and its `href`
// only after the lock (or for the reader's own row) - this file adds neither. A row with an href
// is tappable by the same stretched-link pattern as the Run's board rows (the Run board PR, .cf-rk-go).
// HOUSE rows are marked "· house" and never count for prizes.

import BkMark from './BkMark.js';
import Link from 'next/link';
import BoardsControl from '../boards/BoardsControl.js';
import { youName, phoneBracketLine } from '../../lib/boards/phoneRows.js';

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd']; const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};

/**
 * @param rows   [{ userId, handle, house, rank, points, maxLeft, champ: { name, out } | null, guess, href }]
 * @param me     the reader's own row (or null) - drives the tiles
 */
/** The board's tie sentence, from the board's own tiebreak (the Sportsvyn board, no rules, is the title rule). */
export function tieSentence(key) {
  if (key === 'none') return 'This league has no tiebreak: players tied on points share a rank.';
  if (key === 'total') return 'Ties go to the closest title-game total; still tied, the rank is shared. Once the title game is final, the board sorts tied players by it.';
  return 'Ties go to the closest total, then the closest margin; once the title game is final, the board sorts tied players by it.';
}

export default function BracketBoard({ rows = [], me = null, boards = [], picked = null, viewerId = null, signinHref = '/signin', total = 0, players = null, locked = false, maxPoints = 0, rules = null, chooser = null, join = null }) {
  const mine = (r) => r.isYou === true || (viewerId != null && r.userId != null && String(r.userId) === String(viewerId));
  return (
    <>
      <BoardsControl boards={boards} currentKey={picked ? `league-${picked.id}` : 'sportsvyn'} sport="cfb" game="bracket"
        signedIn={viewerId != null} signinHref={signinHref} />

      <div className="bk-bigtiles" data-tiles="1">
        <div className="t you"><b>{me?.rank != null ? ordinal(me.rank) : '–'}</b><span>You</span></div>
        <div className="t"><b>{me ? me.points : '–'}</b><span>Points</span></div>
        <div className="t"><b>{me ? me.maxLeft : maxPoints || '–'}</b><span>Best possible</span></div>
      </div>

      <div className="cf-sec">
        <h2>{picked ? picked.name : 'Sportsvyn'}</h2>
        <small data-count="1">{players ?? total} playing{players != null && total > players ? ` · ${total} brackets` : ''}</small>
      </div>
      {rules ? <p className="bk-rules" data-rules="1"><b>{rules.label}</b><span> · Tiebreak: {rules.tiebreak}</span></p> : null}
      {join ? (
        <p className="jf-boardjoin" data-board-join="1">
          <span>None of your brackets is in {join.name} yet.</span>
          <Link className="jf-strip-btn" href={join.href}>JOIN</Link>
        </p>
      ) : null}
      {chooser}
      <div className="cf-card" data-board-rows={rows.length}>
        <div className="bk-rk hd"><span>#</span><span>PLAYER</span><span className="ch">CHAMP</span><span className="pt">PTS</span><span className="mx">MAX</span></div>
        {rows.length ? rows.map((r) => (
          <div key={r.entryId ?? r.userId ?? r.handle} className={`bk-rk${mine(r) ? ' you' : ''}`} data-rank={r.rank} data-house={r.house ? '1' : '0'} data-primary={r.primary === false ? '0' : '1'}>
            {r.href ? <Link className="bk-go" data-bracket-link href={r.href} aria-label={`${mine(r) ? 'Your' : `${r.handle}'s`} bracket`} /> : null}
            <span className="n">{r.rank ?? '–'}</span>
            <span className="who">
              <em>{mine(r) ? youName(r.handle) : r.handle}{r.bracketName ? <span className="bk-bn"> · {r.bracketName}</span> : null}{r.house ? <small> · house</small> : null}</em>
              {/* THE PHONE'S LINE (<600px): CHAMP and MAX, folded under the name. */}
              <small className="bk-rk-ph" data-bracket-line="1">{phoneBracketLine(r)}</small>
              {r.guess ? <small data-guess="1">Title guess {r.guess}</small> : null}
            </span>
            <span className={`ch${r.champ?.out ? ' out' : ''}`}>{r.champ ? <BkMark team={r.champ} size={18} /> : null}{r.champ?.name ?? '–'}</span>
            <span className="pt">{r.points}</span>
            <span className="mx">{r.maxLeft}</span>
          </div>
        )) : <p className="cf-none">No brackets in this contest yet.</p>}
      </div>
      <p className="cf-note">
        {locked ? 'Tap a name to see their bracket. ' : 'Brackets are hidden until the lock; then tap a name to see theirs. '}
        {rules?.tiebreakKey === 'none' ? null : <>Under each name: their title-score guess and its total, {locked ? 'shown now that the picks are locked' : 'shown after the lock (before it, only yours)'}.</>}
        {' '}{tieSentence(rules?.tiebreakKey)}
      </p>
      <p className="cf-note">
        A board ranks only the brackets entered in its contest, one row each. On the Sportsvyn board only your primary will count
        for prizes; leagues and crews score with their own rules. House entries play only on the Sportsvyn board,
        are marked, and never count for prizes.
      </p>
    </>
  );
}
