// components/run/cfp/CfpPlayerCard.js - screen 3, the player card: status (note, when it was set, the
// amber missed-games line), the season tiles, the game log (Last 5 | Season) and ADD. Server-rendered;
// the log tabs and ADD are client islands. Shared by The Run · CFP and The Run · NFL.
//
// THE NUMBERS ARE THE POOL BUILDER'S (playerCardFor). With no `card` the card says so rather than
// inventing a line.

import { StatusBadge } from './CfpHead.js';
import { CfpAddButton } from './CfpButtons.js';
import { sixHref } from '../../../lib/run/contestView.js';
import CfpGameLog from './CfpGameLog.js';
import RunMark from './RunMark.js';
import { dateLabel } from '@/lib/time/display';
import { availabilityLine, summaryLine } from '@/lib/run/footballAvailability';

/**
 * @param row   pickRows() row for this player (status, note, refusal, slot)
 * @param card  playerCardFor(): { tiles: [{ label, value, sub? }], last5, season, availability } | null
 *              (last5 / season = his TEAM's completed games, newest first; a game he missed is dnp)
 * @param statusAt  the status row's updated time, already in the page's zone
 * @param base  the sport's route base ('/run/cfp'): where a saved ADD goes back to
 * @param tz    the reader's zone for the game dates (null = the ET fallback)
 */
export default function CfpPlayerCard({ row, card = null, statusAt = null, contestId = null, canEnter = false, base = '/run/cfp', tz = null, sport = 'cfb', leagueId = null }) {
  const tiles = card?.tiles ?? [];
  const last5 = Array.isArray(card?.last5) ? card.last5.slice(0, 5) : [];
  const season = Array.isArray(card?.season) ? card.season : last5;
  const fmt = (iso) => dateLabel(iso, { tz, weekday: false });
  const av = card?.availability ?? null;
  const missed = row.availLine ?? availabilityLine(av, fmt);
  const status = row.badge ? row.badge.label : 'Active';
  return (
    <>
      <div className="cf-card" style={{ padding: '14px' }} data-player={row.playerId}>
        <div className="cf-mkrow">
        <RunMark team={row.team} sport={sport} size={28} />
        <div className="cf-who">
          <b style={{ fontSize: '20px' }}>{row.name}<StatusBadge badge={row.badge} /></b>
          <small>{[row.team, row.position, row.seed != null ? `#${row.seed} seed` : null].filter(Boolean).join(' · ')}</small>
          {row.gameLine || row.kickoff ? <small className="cf-game" data-game="1" style={{ whiteSpace: 'normal' }}>{row.gameLine ?? row.kickoff}</small> : null}
        </div>
        </div>
        <p className="cf-note" data-status-line="1">
          <b>Status: {status}</b>{statusAt ? ` · Updated ${statusAt}` : ''}
        </p>
        {row.warning ? <p className="cf-warn" data-warning="1">{row.warning}</p> : null}
        {row.note && !row.warning ? <p className="cf-note cf-snote" data-status-note="1">{row.note}</p> : null}
        {missed ? <p className="cf-warn" data-avail="1">{missed}</p> : null}
        {row.tag ? <span className="cf-tag">{row.tag}</span> : null}
        {!row.tag && row.reasonLine ? <p className="cf-err">{row.reasonLine}</p> : null}
      </div>

      <div className="cf-sec"><h2>Season</h2></div>
      <div className="cf-tiles" data-tiles={tiles.length || 1}>
        {tiles.length ? tiles.map((t) => (
          <div key={t.label} className="cf-tile"><b>{t.value}</b><span>{t.label}</span>{t.sub ? <small>{t.sub}</small> : null}</div>
        )) : (
          <div className="cf-tile"><b>{row.ppg ?? '–'}</b><span>PPR avg</span></div>
        )}
      </div>

      <div className="cf-sec"><h2>Game log</h2></div>
      <CfpGameLog last5={last5} season={season} tz={tz} summary={summaryLine(av, fmt)} />

      {canEnter ? (
        <p className="cf-note">
          <CfpAddButton wide after={sixHref(base, { league: leagueId })} leagueId={leagueId} contestId={contestId} slot={row.slot} disabled={!row.canAdd}
            label={row.slot ? `ADD AS ${String(row.slotLabel ?? row.slot).toUpperCase()}` : 'ADD'}
            player={{ playerId: row.playerId, teamId: row.teamId, kind: row.kind, position: row.position, name: row.short, team: row.team }} />
        </p>
      ) : null}
    </>
  );
}
