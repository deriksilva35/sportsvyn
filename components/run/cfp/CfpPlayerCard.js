// components/run/cfp/CfpPlayerCard.js - screen 3, the player card: status and
// when it was set, the season tiles (PPR avg plus the position's stats), the
// last five games with their points, and ADD. Server-rendered; ADD is the
// shared client button.
//
// THE NUMBERS ARE THE POOL BUILDER'S (playerCardFor). Until that lands `card`
// is null and the card says so rather than inventing a line.

import { StatusBadge } from './CfpHead.js';
import { CfpAddButton } from './CfpButtons.js';
import { dateLabel } from '@/lib/time/display';

/**
 * @param row   pickRows() row for this player (status, refusal, slot)
 * @param card  playerCardFor(): { tiles: [{ label, value }], last5: [{ home, opponent, kickoffAt, dnp, points, line }] } | null
 *              (last5 = his TEAM's last five completed games, newest first; DNP when he has no line)
 * @param statusAt  the status row's updated time, already in the page's zone
 * @param base  the sport's route base ('/run/cfp'): where a saved ADD goes back to
 * @param tz    the reader's zone for the game dates (null = the ET fallback)
 */
export default function CfpPlayerCard({ row, card = null, statusAt = null, contestId = null, canEnter = false, base = '/run/cfp', tz = null }) {
  const tiles = card?.tiles ?? card?.season ?? [];
  const games = (card?.last5 ?? card?.games ?? []).slice(0, 5);
  const status = row.badge ? row.badge.label : 'Active';
  return (
    <>
      <div className="cf-card" style={{ padding: '14px' }} data-player={row.playerId}>
        <div className="cf-who">
          <b style={{ fontSize: '20px' }}>{row.name}<StatusBadge badge={row.badge} /></b>
          <small>{[row.team, row.position, row.seed != null ? `#${row.seed} seed` : null].filter(Boolean).join(' · ')}</small>
          {row.gameLine || row.kickoff ? <small className="cf-game" data-game="1" style={{ whiteSpace: 'normal' }}>{row.gameLine ?? row.kickoff}</small> : null}
        </div>
        <p className="cf-note" data-status-line="1">
          <b>Status: {status}</b>{row.badge?.note && !row.warning ? ` - ${row.badge.note}` : ''}{statusAt ? ` · Updated ${statusAt}` : ''}
        </p>
        {row.warning ? <p className="cf-warn">{row.warning}</p> : null}
        {row.tag ? <span className="cf-tag">{row.tag}</span> : null}
        {!row.tag && row.reasonLine ? <p className="cf-err">{row.reasonLine}</p> : null}
      </div>

      <div className="cf-sec"><h2>Season</h2></div>
      <div className="cf-tiles" data-tiles={tiles.length || 1}>
        {tiles.length ? tiles.map((t) => (
          <div key={t.label} className="cf-tile"><b>{t.value}</b><span>{t.label}</span></div>
        )) : (
          <div className="cf-tile"><b>{row.ppg ?? '–'}</b><span>PPR avg</span></div>
        )}
      </div>

      <div className="cf-sec"><h2>Last 5 games</h2></div>
      <div className="cf-card">
        {games.length ? (
          <table className="cf-tbl">
            <thead><tr><th className="o">OPP</th><th className="d">DATE</th><th>LINE</th><th className="r">PTS</th></tr></thead>
            <tbody>
              {games.map((g, i) => (
                <tr key={`${g.matchId ?? g.opponent}-${i}`} data-dnp={g.dnp ? '1' : undefined}>
                  <td className="o">{g.opponent ? `${g.home === false ? '@' : 'vs'} ${g.opponent}` : '–'}</td>
                  <td className="d">{g.kickoffAt ? dateLabel(g.kickoffAt, { tz, weekday: false }) : '–'}</td>
                  <td>{g.dnp ? 'DNP' : g.line ?? '–'}</td>
                  <td className="r cf-pts">{g.dnp || g.points == null ? '-' : g.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="cf-none">Game log on the way.</p>}
      </div>

      {canEnter ? (
        <p className="cf-note">
          <CfpAddButton wide after={base} contestId={contestId} slot={row.slot} disabled={!row.canAdd}
            label={row.slot ? `ADD AS ${String(row.slotLabel ?? row.slot).toUpperCase()}` : 'ADD'}
            player={{ playerId: row.playerId, teamId: row.teamId, kind: row.kind, position: row.position, name: row.short, team: row.team }} />
        </p>
      ) : null}
    </>
  );
}
