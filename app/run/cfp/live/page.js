/**
 * /run/cfp/live?league=<id> - screen 5, the live round.
 *
 * PRIVACY BEFORE THE LOCK: lib/run/cfp.js cfpLive -> cfpView.liveRowsFrom
 * masks every other reader's slot until that player's team kicks off; the
 * page never sees the pick. Refreshes on the boards' poller cadence (60 s,
 * the MLB Run board's) while a game is live.
 */

import Link from 'next/link';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import LiveRefresh from '@/components/scores/LiveRefresh';
import { cfpLive } from '@/lib/run/cfp';
import { myLeagues, leagueMemberIds } from '@/lib/leagues/core';
import { CFP_SPORT } from '@/lib/run/cfpView';
import { runSport } from '@/lib/run/sports';
import { screenOf } from '@/lib/run/footballScreens';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpLive from '@/components/run/cfp/CfpLive';
import { cfpGate } from '../gate';
import '../cfp.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Live · The Run · CFP - Sportsvyn' };

export default async function CfpLivePage({ searchParams, sport = CFP_SPORT }) {
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const g = await cfpGate(`${sc.base}/live`, { sport });
  const leagues = g.uid == null ? [] : await myLeagues(g.uid).catch(() => []);
  const picked = leagues.find((l) => String(l.id) === String(q.league ?? '')) ?? null;
  const memberIds = picked ? await leagueMemberIds(picked.id).catch(() => []) : null;
  const live = g.contest
    ? await cfpLive(g.contest, { viewerId: g.uid, memberIds, now: new Date() }).catch(() => ({ rows: [], anyLive: false }))
    : { rows: [], anyLive: false };
  const round = g.contest?.meta?.round ?? null;
  const roundLabel = round ? runSport(sport).roundLabel[round] : null;

  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="live" title="Live round" preview={g.preview} sport={sport} sub={roundLabel ?? 'No round in play yet.'} />
        {live.anyLive ? <LiveRefresh everyMs={60_000} /> : null}
        <div className="cf-chips" aria-label="Boards">
          <Link className={`cf-chip${picked ? '' : ' on'}`} href={`${sc.base}/live`}>Sportsvyn</Link>
          {leagues.map((l) => (
            <Link key={l.id} className={`cf-chip${picked && picked.id === l.id ? ' on' : ''}`}
              href={`${sc.base}/live?league=${l.id}`}>{l.name}</Link>
          ))}
        </div>
        <CfpLive rows={live.rows} roundLabel={roundLabel} />
      </div>
      <SiteFooter />
    </div>
  );
}
