'use client';

// components/boards/BoardsControl.js - ONE control for "which board": the line
//   YOUR BOARDS  [ <current> · <rank> of <N>  v ]  + Start  Join
// replacing the league chips on The Run's Your six and Board pages. Shared and
// game-agnostic: it takes options ([{ key, name, crew, href, standing }], see
// lib/run/boardRanks.js) and navigates by href, so a future /bracket/cfp can use it.
// The list is a bottom sheet on a phone and a popover on a wide screen (boards.css).
// Start / Join are the existing sheets of CfpLeagueActions.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import CfpLeagueActions from '../run/cfp/CfpLeagueActions.js';
import { rankText } from '../../lib/run/rankText.js';
import { boardCookieLine } from '../../lib/boards/defaultBoard.js';

export default function BoardsControl({ boards = [], currentKey = 'sportsvyn', sport = 'cfb', signedIn = false, signinHref = '/signin', game = null }) {
  const [open, setOpen] = useState(false);
  // REMEMBER THE BOARD THEY CHOSE (15 Dec): a ?league= in the URL is a choice; the next visit opens on it.
  useEffect(() => {
    if (!game) return;
    try {
      const line = boardCookieLine(game, sport, new URLSearchParams(window.location.search).get('league'));
      if (line) document.cookie = line;
    } catch (e) {
      console.warn('[boards control] remember', e?.message);
    }
  }, [game, sport, currentKey]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const cur = boards.find((b) => b.key === currentKey) ?? boards[0] ?? null;
  return (
    <div className="bc" data-boards-control="1">
      <span className="bc-lbl">YOUR BOARDS</span>
      <div className="bc-pick">
        <button type="button" className="bc-cur" aria-haspopup="listbox" aria-expanded={open} data-current={cur?.key ?? ''}
          onClick={() => setOpen((o) => !o)}>
          <span className="bc-name">{cur?.name ?? 'Sportsvyn'}</span>
          <span className="bc-rank">{rankText(cur?.standing ?? null)}</span>
          <span className="bc-caret" aria-hidden="true">{open ? '▴' : '▾'}</span>
        </button>
        {open ? (
          <>
            <div className="bc-scrim" role="presentation" onClick={() => setOpen(false)} />
            <ul className="bc-list" role="listbox" aria-label="Your boards">
              {boards.map((b) => (
                <li key={b.key} role="option" aria-selected={b.key === cur?.key}>
                  <Link className={`bc-row${b.key === cur?.key ? ' on' : ''}`} href={b.href} data-board={b.key} onClick={() => setOpen(false)}>
                    <span className="bc-name">{b.name}</span>
                    <span className="bc-rank">{rankText(b.standing)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
      <CfpLeagueActions sport={sport} signedIn={signedIn} signinHref={signinHref} variant="buttons" />
    </div>
  );
}
