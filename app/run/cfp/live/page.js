/**
 * /run/cfp/live?league=<id> - screen 5, the live round.
 *
 * PRIVACY BEFORE THE LOCK: lib/run/cfp.js cfpLive -> cfpView.liveRowsFrom
 * masks every other reader's slot until that player's team kicks off; the
 * page never sees the pick. Refreshes on the boards' poller cadence (60 s,
 * the MLB Run board's) while a game is live.
 */

import { previewSetOf } from '@/lib/run/previewSet';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import LiveRefresh from '@/components/scores/LiveRefresh';
import { cfpLive, openRoundContests } from '@/lib/run/cfp';
import { roundFromParam, entryFromParam, roundKeyOf, lineupHref } from '@/lib/run/lineupView';
import { boardScope } from '@/lib/leagues/boardScope';
import { chipLabel } from '@/lib/leagues/scope';
import { CFP_SPORT, roundTitle } from '@/lib/run/cfpView';
import { screenOf } from '@/lib/run/footballScreens';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpLive, { CfpRoundSwitch } from '@/components/run/cfp/CfpLive';
import { cfpGate } from '../gate';
import '../cfp.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Live · The Run · CFP - Sportsvyn' };

export default async function CfpLivePage({ searchParams, sport = CFP_SPORT }) {
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const g = await cfpGate(`${sc.base}/live`, { sport });
  const { leagues, picked, memberIds, missing } = await boardScope(g.uid, q.league ?? null, { game: 'run', sport });
  if (missing) notFound();
  // THE ROUND: ?round= names one that exists (opened); else the round in play. ?entry= opens that entry's
  // lineup. Either way every row is built by cfpLive -> liveRowsFrom, so a slot of another reader's whose club
  // has not kicked off never leaves the server (the unlocked player is not in the props at all).
  const now = new Date();
  const rounds = g.contest ? await openRoundContests(g.contest.season_year, { sport, preview: g.preview, previewSet: previewSetOf(g.contest), now }) : [];
  const asked = roundFromParam(rounds, q.round);
  const contest = (asked && rounds.find((r) => r.round === asked)?.contest) || g.contest;
  const current = contest ? roundKeyOf(contest, sport) : null;
  const entry = entryFromParam(q.entry);
  const live = contest
    ? await cfpLive(contest, { viewerId: g.uid, memberIds, now, leagueId: picked?.id ?? null }).catch(() => ({ rows: [], anyLive: false }))
    : { rows: [], anyLive: false };
  const roundLabel = contest ? roundTitle(contest, sport) : null;

  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="live" title="Live round" preview={g.preview} practice={g.practice} sport={sport} sub={roundLabel ?? 'No round in play yet.'} />
        {live.anyLive ? <LiveRefresh everyMs={60_000} /> : null}
        <CfpRoundSwitch rounds={rounds} current={current} base={sc.base} league={picked?.id ?? null} entry={entry} />
        <div className="cf-chips" aria-label="Boards">
          <Link className={`cf-chip${picked ? '' : ' on'}`} href={lineupHref({ base: sc.base, round: asked })}>Sportsvyn</Link>
          {leagues.map((l) => (
            <Link key={l.id} className={`cf-chip${picked && picked.id === l.id ? ' on' : ''}`}
              href={lineupHref({ base: sc.base, round: asked, league: l.id })}>{chipLabel(l)}</Link>
          ))}
        </div>
        <CfpLive rows={live.rows} roundLabel={roundLabel} focus={entry} sport={sport} />
      </div>
      <SiteFooter />
    </div>
  );
}
