'use client';

// components/run/cfp/CfpGameLog.js - the player card's game log: "Last 5" (default) | "Season".
// Both tabs are his TEAM's completed games, newest first (lib/run/footballLast5.js); a game he
// missed is a muted row with "-" for line and points. The data arrives decided - this draws it.
// Shared by The Run · CFP and The Run · NFL.

import { useState } from 'react';
import { dateLabel } from '@/lib/time/display';

export const GAME_LOG_TABS = Object.freeze([
  { key: 'last5', label: 'Last 5' },
  { key: 'season', label: 'Season' },
]);

function LogTable({ games, tz }) {
  if (!games.length) return <p className="cf-none">Game log on the way.</p>;
  return (
    <table className="cf-tbl cf-log">
      <thead><tr><th className="o">DATE · OPP</th><th>LINE</th><th className="r">PTS</th></tr></thead>
      <tbody>
        {games.map((g, i) => (
          <tr key={`${g.matchId ?? g.opponent}-${i}`} className={g.dnp ? 'dnp' : undefined} data-dnp={g.dnp ? '1' : undefined}>
            <td className="o">
              {g.kickoffAt ? dateLabel(g.kickoffAt, { tz, weekday: false }) : '-'}
              {' · '}{g.opponent ? `${g.home === false ? '@' : 'vs'} ${g.opponent}` : '-'}
            </td>
            <td>{g.dnp ? '-' : g.line ?? '-'}</td>
            <td className="r cf-pts">{g.dnp || g.points == null ? '-' : g.points}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function CfpGameLog({ last5 = [], season = [], tz = null, summary = null }) {
  const [tab, setTab] = useState('last5');
  const games = tab === 'season' ? season : last5;
  return (
    <div className="cf-gl" data-tab={tab}>
      <div className="cf-chips" role="tablist" aria-label="Game log">
        {GAME_LOG_TABS.map((t) => (
          <button key={t.key} type="button" role="tab" id={`cf-gl-${t.key}`} aria-selected={tab === t.key}
            aria-controls="cf-gl-panel" className={`cf-chip${tab === t.key ? ' on' : ''}`} data-tab-btn={t.key}
            onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>
      {summary ? <p className="cf-note cf-sum" data-summary="1">{summary}</p> : null}
      <div className="cf-card" id="cf-gl-panel" role="tabpanel" aria-labelledby={`cf-gl-${tab}`}>
        <LogTable games={games} tz={tz} />
      </div>
    </div>
  );
}
