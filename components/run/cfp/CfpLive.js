// components/run/cfp/CfpLive.js - screen 5, the live round: rank, name,
// "N playing · N to go", round points, and a LINEUP button that opens that
// entry's six with each player's live line and points. PURE - the LINEUP is a
// <details>, so it opens without a client bundle.
//
// IT DRAWS ONLY WHAT IT IS GIVEN. Rows come from lib/run/cfpView.js
// liveRowsFrom(), whose maskSlot() leaves another reader's not-yet-kicked-off
// pick out of the object entirely - a hidden slot carries no name, team or id
// to print, so this reads "Hidden until kickoff" because it has nothing else.

import Link from 'next/link';
import RunMark from './RunMark.js';
import { lineupHref } from '../../../lib/run/lineupView.js';

/** The round switcher: one chip per round that exists, the picked one on. Keeps the league and the open entry. */
export function CfpRoundSwitch({ rounds = [], current = null, base = '/run/cfp', league = null, entry = null }) {
  if (!rounds || rounds.length < 2) return null;
  return (
    <div className="cf-chips" aria-label="Rounds" data-round-switch>
      {rounds.map((r) => (
        <Link key={r.round} className={`cf-chip${r.round === current ? ' on' : ''}`} data-round={r.round}
          aria-current={r.round === current ? 'true' : undefined}
          href={lineupHref({ base, entry, round: r.round, league })}>{r.short}</Link>
      ))}
    </div>
  );
}

export default function CfpLive({ rows = [], roundLabel = null, focus = null, sport = 'cfb' }) {
  return (
    <>
      <div className="cf-sec"><h2>{roundLabel ?? 'This round'}</h2><small>{rows.length} playing</small></div>
      <div className="cf-card" data-live-rows={rows.length}>
        {rows.length ? rows.map((r) => (
          <div key={r.userId} id={`e-${r.userId}`} className={`cf-lv${r.you ? ' you' : ''}${focus != null && String(focus) === String(r.userId) ? ' focus' : ''}`} data-user={r.userId} data-rank={r.rank}>
            <details open={focus != null && String(focus) === String(r.userId) ? true : undefined}>
              <summary className="cf-lv-row">
                <span className="n">{r.rank}</span>
                <span className="h">
                  <b><em>{r.you ? 'you' : r.handle}</em>{r.house ? <small> · house</small> : null}</b>
                  <small>{r.playing} playing · {r.toGo} to go</small>
                </span>
                <span className="p">{r.points}</span>
                <span className="cf-lu">LINEUP</span>
              </summary>
              <div className="cf-lv-five">
                {r.slots.map((s) => (
                  <div key={s.slot} className="cf-slot" data-slot={s.slot} data-state={s.state}>
                    <span className="cf-pos">{s.label}</span>
                    {s.hidden ? (
                      <div className="cf-who"><b className="cf-hidden">Hidden until kickoff</b></div>
                    ) : s.state === 'empty' ? (
                      <div className="cf-who"><b className="cf-hidden">Empty</b></div>
                    ) : (
                      <div className="cf-mkrow">
                        <RunMark team={s.team} sport={sport} size={18} />
                        <div className="cf-who">
                          <b>{s.name}{s.live ? <span className="cf-badge live">LIVE</span> : null}</b>
                          <small>{[s.team, s.line].filter(Boolean).join(' · ') || (s.started ? 'no stats yet' : 'yet to kick off')}</small>
                        </div>
                      </div>
                    )}
                    <span className="cf-pts">{s.hidden || s.points == null ? '' : s.points}</span>
                  </div>
                ))}
              </div>
            </details>
          </div>
        )) : <p className="cf-none">Nobody has a six in this round yet.</p>}
        {focus != null && rows.length && !rows.some((r) => String(r.userId) === String(focus))
          ? <p className="cf-none" data-no-entry>That entry has no six in this round.</p> : null}
      </div>
      <p className="cf-note">A pick stays hidden until his team kicks off. Points marked LIVE can still move until the final stats land.</p>
    </>
  );
}
