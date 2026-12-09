'use client';

// components/run/cfp/CfpPicker.js - screen 2, "Pick a player". Team and day
// chips, "Playing only" on by default, and one row per player: team, seed,
// game line (vs / @ opponent, day, PT time), PPR avg, status badge + note, ADD.
//
// EVERY ROW ARRIVES DECIDED. lib/run/cfpView.js pickRows() ran the engine's
// refuseReason and status canAdd on the server; this component filters and
// draws, and never decides who may be added. A burned or already-picked row is
// greyed with its tag; an OUT / OPTED OUT row says why it cannot be added; a Q
// row adds with its warning line showing.

import { useMemo, useState } from 'react';
import Link from 'next/link';
import RunMark from './RunMark.js';
import { CfpAddButton } from './CfpButtons.js';
import { sixHref } from '../../../lib/run/contestView.js';

export default function CfpPicker({
  rows = [], contestId = null, slot = null, slotLabel = null, teams = [], days = [],
  canEnter = false, signinHref = '/signin', base = '/run/cfp', sport = 'cfb', leagueId = null, initialTeam = null,
}) {
  // ?team=<id> (tapping a club on the Bracket tab) opens the list filtered to that club.
  const [team, setTeam] = useState(initialTeam != null ? String(initialTeam) : 'all');
  const [day, setDay] = useState('all');
  // A club opened from the Bracket tab that is on a bye / out has nobody playing: start with the toggle OFF so its players show (tagged).
  const [playingOnly, setPlayingOnly] = useState(!teams.find((t) => initialTeam != null && String(t.teamId) === String(initialTeam))?.off);

  const shown = useMemo(() => rows.filter((r) => (slot ? r.eligible : true)
    && (team === 'all' || String(r.teamId) === String(team))
    && (day === 'all' || r.day === day)
    && (!playingOnly || r.playing || r.mine)), [rows, slot, team, day, playingOnly]);   // ON hides bye / out players; OFF shows them tagged, greyed, last

  return (
    <div className="cf-picker" data-slot={slot ?? ''}>
      <div className="cf-chips" aria-label="Teams">
        <button type="button" className={`cf-chip${team === 'all' ? ' on' : ''}`} onClick={() => setTeam('all')}>All teams</button>
        {teams.map((t) => (
          <button key={t.teamId} type="button" className={`cf-chip${String(team) === String(t.teamId) ? ' on' : ''}`}
            onClick={() => setTeam(String(t.teamId))} data-team={t.teamId} data-off={t.off ?? undefined}>{t.abbr}{t.seed ? ` · ${t.seed}` : ''}</button>
        ))}
      </div>
      {days.length > 1 ? (
        <div className="cf-chips" aria-label="Days">
          <button type="button" className={`cf-chip${day === 'all' ? ' on' : ''}`} onClick={() => setDay('all')}>All days</button>
          {days.map((d) => (
            <button key={d.key} type="button" className={`cf-chip${day === d.key ? ' on' : ''}`}
              onClick={() => setDay(d.key)} data-day={d.key}>{d.label}</button>
          ))}
        </div>
      ) : null}
      <label className="cf-toggle">
        <input type="checkbox" checked={playingOnly} onChange={(e) => setPlayingOnly(e.target.checked)} data-playing-only="1" />
        Playing only
      </label>

      {shown.length ? <p className="cf-note cf-hint" data-hint="1">Tap a name for his season and last 5</p> : null}
      <div className="cf-card">
        {shown.length ? shown.map((r) => {
          const gone = r.mine || r.usedIn != null || !r.canAdd;
          return (
            <div key={r.playerId} className={`cf-prow${gone ? ' gone' : ''}${r.off ? ' off' : ''}`} data-player={r.playerId} data-off={r.off ?? undefined}
              data-reason={r.reason ?? ''} data-tag={r.tag ?? ''}>
              {/* THE WHOLE ROW BODY IS ONE LINK to his card; ADD stays its sibling (no interactive inside a link). */}
              <Link className="cf-rowlink" href={sixHref(base, { path: `/player/${r.playerId}`, slot, league: leagueId })}>
                <RunMark team={r.team} sport={sport} size={28} />
                <div className="cf-who">
                  <b className="nm">
                    {r.short}
                    {r.badge ? <span className={`cf-badge ${r.badge.status}`} data-status={r.badge.status}>{r.badge.label}</span> : null}
                  </b>
                  <div className="cf-meta">
                    <i>{r.team}</i>
                    {r.position ? <span>{r.position}</span> : null}
                    {r.gameLine ? <span data-game="1">{r.gameLine}</span> : r.kickoff ? <span>{r.kickoff}</span> : null}
                    <span>{r.ppg != null ? `${r.ppg} PPR avg` : '– PPR avg'}</span>
                  </div>
                  {r.note && !r.warning ? <small data-status-note="1">{r.note}</small> : null}
                  {r.warning ? <p className="cf-warn">{r.warning}</p> : null}
                  {r.availLine ? <p className="cf-warn" data-avail="1">{r.availLine}</p> : null}
                  {r.tag ? <span className="cf-tag">{r.tag}</span> : null}
                  {!r.tag && r.reasonLine ? <p className="cf-err">{r.reasonLine}</p> : null}
                </div>
                <span className="cf-chev" aria-hidden="true">&#8250;</span>
              </Link>
              {canEnter ? (
                <CfpAddButton contestId={contestId} slot={r.slot} after={sixHref(base, { league: leagueId })} leagueId={leagueId} disabled={!r.canAdd}
                  player={{ playerId: r.playerId, teamId: r.teamId, kind: r.kind, position: r.position, name: r.short, team: r.team }} />
              ) : null}
            </div>
          );
        }) : (
          <p className="cf-none">
            {rows.length ? `Nobody matches${playingOnly ? ' - try turning off "Playing only"' : ''}.`
              : `The player pool for this round is still being built${slotLabel ? ` - ${slotLabel}s will show here` : ''}.`}
          </p>
        )}
      </div>
      {!canEnter ? <p className="cf-note"><Link className="cf-btn wide" href={signinHref}>Sign in to add players</Link></p> : null}
    </div>
  );
}
