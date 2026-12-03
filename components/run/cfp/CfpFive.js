// components/run/cfp/CfpFive.js - screen 1, "Your six": the round strip, the
// six slot rows (an empty one reads "+ Add a WR"), the burned note and the
// boards this one six counts on. A server component; the only client parts
// are the remove buttons.

import Link from 'next/link';
import { RoundStrip, StatusBadge } from './CfpHead.js';
import { CfpClearButton } from './CfpButtons.js';

/**
 * @param slots    [{ slot, label, add, playerId, name, team, position, badge, warning, locked, points, gameLine }]
 * @param strip    roundStrip()
 * @param burned   [{ playerId, name, team, round, short }]
 * @param boards   [{ key, name, href }] - Sportsvyn first, then each private league
 * @param canEnter the reader may change this five (signed in, let in, round open)
 */
export default function CfpFive({
  contestId = null, roundLabel = null, slots = [], strip = [], burned = [], boards = [],
  canEnter = false, signedIn = false, signinHref = '/signin', phase = 'open', total = null,
  base = '/run/cfp', preview = false,
}) {
  const filled = slots.filter((s) => s.playerId != null).length;
  return (
    <>
      <RoundStrip strip={strip} />
      <div className="cf-sec">
        <h2>{roundLabel ?? 'Your six'}</h2>
        <small>{phase === 'open' ? `${filled} of ${slots.length} set` : total != null ? `${total} pts` : null}</small>
      </div>
      {preview ? <p className="cf-note" data-preview-note="1">Test round - picks are cleared after it settles. Your leagues stay.</p> : null}
      <div className="cf-card" data-five="1">
        {slots.map((s) => (
          <div key={s.slot} className="cf-slot" data-slot={s.slot} data-filled={s.playerId != null ? '1' : '0'}>
            <span className="cf-pos">{s.label}</span>
            {s.playerId != null ? (
              <div className="cf-who">
                <b>{s.name}<StatusBadge badge={s.badge} /></b>
                <small>{[s.team, s.position].filter(Boolean).join(' · ')}</small>
                {s.gameLine ? <small className="cf-game" data-game="1" style={{ whiteSpace: 'normal' }}>{s.gameLine}</small> : null}
              </div>
            ) : (
              <div className="cf-who">
                {canEnter && !s.locked
                  ? <Link className="cf-add" href={`${base}/pick?slot=${s.slot}`}>{s.add}</Link>
                  : <b className="cf-hidden">{signedIn ? s.add.replace(/^\+ /, '') : 'Empty'}</b>}
              </div>
            )}
            <div className="cf-side">
              {s.points != null && phase !== 'open' ? <span className="cf-pts">{s.points}</span> : null}
              {s.playerId != null && canEnter && !s.locked ? (
                <>
                  <Link className="cf-x" href={`${base}/pick?slot=${s.slot}`}>Swap</Link>
                  <CfpClearButton contestId={contestId} slot={s.slot} />
                </>
              ) : s.locked ? <span className="cf-lock">LOCKED</span> : null}
            </div>
            {s.playerId != null && s.warning ? <p className="cf-warn">{s.warning}</p> : null}
          </div>
        ))}
      </div>
      {!signedIn ? (
        <p className="cf-note"><Link className="cf-btn wide" href={signinHref}>Sign in to set your six</Link></p>
      ) : null}

      <p className="cf-note" data-burned={burned.length}>
        <b>Burned so far:</b>{' '}
        {burned.length ? `${burned.map((b) => `${b.name} (${b.short})`).join(', ')}.` : 'nobody yet.'}
        {' '}A player is burned once his team kicks off - you cannot use him again this playoff.
      </p>

      <div className="cf-sec"><h2>Boards</h2><small>One entry counts on every board</small></div>
      <div className="cf-chips">
        {boards.map((b) => <Link key={b.key} className="cf-chip" href={b.href} data-board={b.key}>{b.name}</Link>)}
        <Link className="cf-chip ghost" href="/leagues/new">+ Start a league</Link>
      </div>
    </>
  );
}
