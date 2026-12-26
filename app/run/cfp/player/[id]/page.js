/**
 * /run/cfp/player/[id]?slot= - screen 3, the player card.
 *
 * The row (status, seed, kickoff, whether he can be added and why not) is the
 * picker's own pickRows row for this player, so the card and the list never
 * disagree; the season tiles and last five are playerCardFor's.
 */

import Link from 'next/link';
import { notFound } from 'next/navigation';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { runView } from '@/lib/run/entry';
import { roundMatches, roundGames } from '@/lib/run/pool';
import { cfpPlayerCard } from '@/lib/run/cfp';
import { pickRows, lineupOfView, CFP_SPORT } from '@/lib/run/cfpView';
import { runSport } from '@/lib/run/sports';
import { screenOf } from '@/lib/run/footballScreens';
import { dateTimeLabel, dateLabel } from '@/lib/time/display';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpPlayerCard from '@/components/run/cfp/CfpPlayerCard';
import { cfpGate } from '../../gate';
import { runContests } from '../../contests';
import { sixHref } from '@/lib/run/contestView';
import '../../cfp.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Player · The Run · CFP - Sportsvyn' };

export default async function CfpPlayerPage({ params, searchParams, sport = CFP_SPORT }) {
  const { id } = await params;
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const spec = runSport(sport);
  const slot = spec.slots.includes(String(q.slot)) ? String(q.slot) : null;
  const g = await cfpGate(`${sc.base}/player/${encodeURIComponent(String(id))}`, { sport });
  const now = new Date();
  const contest = g.contest;
  if (!contest) notFound();
  const tz = g.tz ?? null;
  // JOIN-FIRST: the card's ADD is for the contest the picker was opened on (?league=).
  const { leagueId } = await runContests(g.uid, contest, sport, q.league);
  const [view, matchRows, { card, statusAt }] = await Promise.all([
    runView(g.uid, contest, { now, leagueId }).catch(() => null),
    roundMatches(contest).catch(() => []),
    cfpPlayerCard(String(id), contest.season_year, sport).catch(() => ({ card: null, statusAt: null })),
  ]);
  const rows = view ? pickRows(view.pool, {
    slot, lineup: lineupOfView(view), used: view.used, clubs: view.clubs, games: roundGames(matchRows), now, sport,
    kickoffLabel: (iso) => dateTimeLabel(iso, { tz, generic: true }), dateOf: (iso) => dateLabel(iso, { tz, weekday: false }),
  }) : [];
  const row = rows.find((r) => r.playerId === String(id));
  if (!row) notFound();

  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="five" title={row.name} preview={g.preview} practice={g.practice} sport={sport} sub={[row.team, row.position].filter(Boolean).join(' · ')} />
        <p className="cf-note"><Link href={sixHref(sc.base, { path: '/pick', slot, league: leagueId })}>&#8249; Pick a player</Link></p>
        <CfpPlayerCard sport={sport} base={sc.base} row={{ ...row, slotLabel: row.slot ? spec.slotLabel[row.slot] : null }} card={card}
          statusAt={statusAt ? dateTimeLabel(statusAt, { tz, generic: true }) : null}
          contestId={contest.id} leagueId={leagueId} tz={tz} canEnter={g.access.enter && view?.phase === 'open'} />
      </div>
      <SiteFooter />
    </div>
  );
}
