/**
 * /run/cfp/board?league=<id> - screen 4, the board.
 *
 * SPORTSVYN IS EVERYONE: every entry is on it automatically. A league chip is
 * the same standing filtered to that league's members - THE SAME SPINE AS THE
 * MLB RUN (lib/leagues/core, runLive with memberIds): one five a round, scored
 * in every league. House personas are tagged and never count for prizes.
 * A PREVIEW round is its own board (runBoard's preview scope) and says so; it
 * never adds to the real totals.
 */

import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import LiveRefresh from '@/components/scores/LiveRefresh';
import { runLive } from '@/lib/boards/mlb';
import { roundColumnsFor } from '@/lib/run/board';
import { settledRounds } from '@/lib/run/create';
import { myLeagues, leagueMemberIds } from '@/lib/leagues/core';
import { cfpShort, CFP_SPORT } from '@/lib/run/cfpView';
import { runSport, seasonNowFor } from '@/lib/run/sports';
import { screenOf } from '@/lib/run/footballScreens';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpBoard from '@/components/run/cfp/CfpBoard';
import { cfpGate } from '../gate';
import '../cfp.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Board · The Run · CFP - Sportsvyn' };

export default async function CfpBoardPage({ searchParams, sport = CFP_SPORT }) {
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const g = await cfpGate(`${sc.base}/board`, { sport });
  const now = new Date();
  const season = g.season ?? seasonNowFor(sport, now);
  const leagues = g.uid == null ? [] : await myLeagues(g.uid).catch(() => []);
  const picked = leagues.find((l) => String(l.id) === String(q.league ?? '')) ?? null;
  const memberIds = picked ? await leagueMemberIds(picked.id).catch(() => []) : null;
  const [live, done] = await Promise.all([
    runLive(season, { sport, preview: g.preview, memberIds, now })
      .catch(() => ({ rows: [], liveContestId: null, liveRound: null })),
    settledRounds(season, { sport }).catch(() => []),
  ]);
  const columns = roundColumnsFor(sport).map((c) => ({ ...c, short: cfpShort(c.round, sport) }));
  const roundsLeft = runSport(sport).rounds.length - done.length;

  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="board" title="Board" preview={g.preview} sport={sport} sub="One five a round, on every board you are on." />
        {live.liveContestId != null ? <LiveRefresh everyMs={60_000} /> : null}
        <CfpBoard rows={live.rows} columns={columns} leagues={leagues} picked={picked} viewerId={g.uid}
          roundsLeft={roundsLeft} preview={g.preview} liveRound={live.liveRound} base={sc.base} />
      </div>
      <SiteFooter />
    </div>
  );
}
