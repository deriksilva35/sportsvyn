// components/run/cfp/CfpFive.js - screen 1, "Your six": the round strip, the
// six slot rows (an empty one reads "+ Add a WR"), the burned note and the
// boards this one six counts on. A server component; the only client parts
// are the remove buttons.

import Link from 'next/link';
import { RoundStrip, StatusBadge } from './CfpHead.js';
import { CfpClearButton, CfpSubmitButton } from './CfpButtons.js';
import RunMark from './RunMark.js';
import BoardsControl from '../../boards/BoardsControl.js';
import { sixHref, burnNames, BURN_SENTENCE } from '../../../lib/run/contestView.js';

/**
 * @param slots    [{ slot, label, add, playerId, name, team, position, badge, warning, locked, points, gameLine }]
 * @param strip    roundStrip()
 * @param roundNav the CFP's round chips as links: { hrefFor(round), selected } (null = plain chips)
 * @param byeStrip the one-line strip under the chips: { text, href } (lib/run/cfpBracket.js roundStripText); null = none
 * @param burned   [{ playerId, name, team, round, short }]
 * @param boards   buildBoardOptions(): [{ key, name, crew, href, standing }] - Sportsvyn, leagues, crews
 * @param canEnter the reader may change this five (signed in, let in, round open)
 * @param contest  JOIN-FIRST (migration 162): { leagueId, joinFirst } - which contest's six this is; links and the
 *                 remove button carry the league, and the burned line is THIS contest's. null = today's screen.
 * @param submit   runView().submit - the Submit six button's state (football only); null = no button
 * @param children rendered between the boards control and the six (the contest bar, the switch)
 */
export default function CfpFive({
  contestId = null, roundLabel = null, slots = [], strip = [], burned = [], boards = [],
  canEnter = false, signedIn = false, signinHref = '/signin', phase = 'open', total = null,
  base = '/run/cfp', preview = false, practice = false, sport = 'cfb', contest = null, children = null, roundNav = null, byeStrip = null, submit = null,
}) {
  const league = contest?.leagueId ?? null;
  const filled = slots.filter((s) => s.playerId != null).length;
  return (
    <>
      <RoundStrip strip={strip} hrefFor={roundNav?.hrefFor ?? null} selected={roundNav?.selected ?? null} />
      {byeStrip?.text ? (
        <Link className="cf-bye" href={byeStrip.href} data-bye-strip="1" data-round={roundNav?.selected ?? ''}>
          <span>{byeStrip.text}</span><i aria-hidden="true">&#8250;</i>
        </Link>
      ) : null}
      <BoardsControl boards={boards} currentKey={league != null ? `league-${league}` : 'sportsvyn'} sport={sport} signedIn={signedIn} signinHref={signinHref} game="run" />
      {children}
      <div className="cf-sec">
        <h2>{roundLabel ?? 'Your six'}</h2>
        <small>{phase === 'open' ? `${filled} of ${slots.length} set` : total != null ? `${total} pts` : null}</small>
      </div>
      {preview ? <p className="cf-note" data-preview-note="1">{practice ? 'Practice round - just for fun. It mints no coins and counts toward nothing.' : 'Test round - picks are cleared after it settles. Your leagues stay.'}</p> : null}
      <div className="cf-card" data-five="1">
        {slots.map((s) => (
          <div key={s.slot} className="cf-slot" data-slot={s.slot} data-filled={s.playerId != null ? '1' : '0'}>
            <span className="cf-pos">{s.label}</span>
            {s.playerId != null ? (
              <div className="cf-mkrow">
                <RunMark team={s.team} sport={sport} size={28} />
                <div className="cf-who">
                  <b>{s.name}<StatusBadge badge={s.badge} /></b>
                  <small>{[s.team, s.position].filter(Boolean).join(' · ')}</small>
                  {s.gameLine ? <small className="cf-game" data-game="1" style={{ whiteSpace: 'normal' }}>{s.gameLine}</small> : null}
                </div>
              </div>
            ) : (
              <div className="cf-who">
                {canEnter && !s.locked
                  ? <Link className="cf-add" href={sixHref(base, { path: '/pick', slot: s.slot, league })}>{s.add}</Link>
                  : <b className="cf-hidden">{signedIn ? s.add.replace(/^\+ /, '') : 'Empty'}</b>}
              </div>
            )}
            <div className="cf-side">
              {s.points != null && phase !== 'open' ? <span className="cf-pts">{s.points}</span> : null}
              {s.playerId != null && canEnter && !s.locked ? (
                <>
                  <Link className="cf-x" href={sixHref(base, { path: '/pick', slot: s.slot, league })}>Swap</Link>
                  <CfpClearButton contestId={contestId} slot={s.slot} leagueId={league} />
                </>
              ) : s.locked ? <span className="cf-lock">LOCKED</span> : null}
            </div>
            {s.playerId != null && s.warning ? <p className="cf-warn">{s.warning}</p> : null}
          </div>
        ))}
      </div>
      {submit && canEnter && phase === 'open' ? <CfpSubmitButton contestId={contestId} submit={submit} leagueId={league} /> : null}
      {!signedIn ? (
        <p className="cf-note"><Link className="cf-btn wide" href={signinHref}>Sign in to set your six</Link></p>
      ) : null}

      {contest?.joinFirst ? (
        <p className="cf-note" data-burned={burned.length} data-burn-contest={league ?? 'sportsvyn'}>
          <b>Burned in this contest:</b> {burnNames(burned)} {BURN_SENTENCE}
        </p>
      ) : (
        <p className="cf-note" data-burned={burned.length}>
          <b>Burned so far:</b>{' '}
          {burnNames(burned)}
          {' '}A player is burned once his team kicks off - you cannot use him again this playoff.
        </p>
      )}
    </>
  );
}
