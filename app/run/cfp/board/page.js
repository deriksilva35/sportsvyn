/**
 * /run/cfp/board?league=<id> - screen 4, the board.
 *
 * JOIN-FIRST (migration 162): the Sportsvyn board ranks the sixes in the Sportsvyn
 * contest; a league chip ranks that league's own sixes (lib/run/leagueSixes.js) -
 * one six per contest per round. Without 162 it is today's member filter. House personas are tagged and never count for prizes.
 * A PREVIEW round is its own board (runBoard's preview scope) and says so; it
 * never adds to the real totals.
 */

import { notFound } from 'next/navigation';
import Link from 'next/link';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import LiveRefresh from '@/components/scores/LiveRefresh';
import { runLive } from '@/lib/boards/mlb';
import { roundColumnsFor } from '@/lib/run/board';
import { previewColumns, previewRoundsLeft } from '@/lib/run/leagueView';
import { sql } from '@/lib/db';
import { settledRounds } from '@/lib/run/create';
import { leagueMemberJoins } from '@/lib/leagues/core';
import { boardScope, resolveBoard } from '@/lib/leagues/boardScope';
import { cookies } from 'next/headers';
import { boardCookieName } from '@/lib/boards/defaultBoard';
import { runBoardOptions } from '@/lib/run/boardRanks';
import { cfpShort, CFP_SPORT } from '@/lib/run/cfpView';
import { runSport, seasonNowFor } from '@/lib/run/sports';
import { previewSetOf } from '@/lib/run/previewSet';
import { screenOf } from '@/lib/run/footballScreens';
import { roundFromParam } from '@/lib/run/lineupView';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpBoard from '@/components/run/cfp/CfpBoard';
import { joinFirstOn } from '@/lib/run/joinFirstProbe';
import { myLeagueEntries, roundJoinable } from '@/lib/run/leagueSixes';
import { notInRoundHref, NOT_IN_ROUND_LINE } from '@/lib/run/contestView';
import { cfpGate } from '../gate';
import '../cfp.css';
import '../boards.css';
import '../runjoin.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Board · The Run · CFP - Sportsvyn' };

async function previewContestsOf(season, sport, previewSet = '') {
  return sql`
    SELECT c.meta->>'label' AS label, (c.meta->>'roundIndex')::int AS "roundIndex", c.settled
      FROM contests c
     WHERE c.game_type = 'run' AND c.sport = ${sport} AND c.season_year = ${season}
       AND COALESCE((c.meta->>'preview')::boolean, false)
       AND COALESCE(c.meta->>'preview_set', '') = ${String(previewSet ?? '')}
     ORDER BY 2 ASC NULLS LAST, c.id ASC`.catch((e) => { console.error("[run board] preview contests", e?.message); return []; });
}

export default async function CfpBoardPage({ searchParams, sport = CFP_SPORT }) {
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const g = await cfpGate(`${sc.base}/board`, { sport });
  const now = new Date();
  const season = g.season ?? seasonNowFor(sport, now);
  // THE RUN'S LEAGUES FOR THIS SPORT (game 'run', sport cfb|nfl): a crew, or a league that plays this Run.
  // A ?league= that is not on that list is no board at all (404).
  // THE DEFAULT BOARD (15 Dec): the link, else the remembered choice, else the newest private league, else Sportsvyn.
  const choice = await resolveBoard(g.uid, q.league ?? null, { game: 'run', sport, remembered: (await cookies()).get(boardCookieName('run', sport))?.value });
  const { leagues, picked, memberIds, missing } = await boardScope(g.uid, choice.param, { game: 'run', sport, known: choice.leagues });
  if (missing) notFound();
  const joinedAt = picked ? await leagueMemberJoins(picked.id).catch((e) => { console.error("[run board] member joins", e?.message); return null; }) : null;
  // A TEST RUN IS ITS OWN BOARD (lib/run/previewSet.js): the round in view names it.
  const previewSet = previewSetOf(g.contest);
  const [live, done, tests] = await Promise.all([
    // JOIN-FIRST: a league board ranks the league's own sixes (leagueId); joinedAt is a backstop only.
    runLive(season, { sport, preview: g.preview, previewSet, memberIds, joinedAt, now, leagueId: picked?.id ?? null })
      .catch(() => ({ rows: [], liveContestId: null, liveRound: null })),
    settledRounds(season, { sport }).catch(() => []),
    g.preview ? previewContestsOf(season, sport, previewSet) : Promise.resolve([]),
  ]);
  // The control's boards, with the reader's rank on each; the board in view reuses the rows read above.
  const boards = await runBoardOptions(g.uid, leagues, { sport, base: sc.base, season, preview: g.preview, previewSet, now,
    known: { [picked ? `league-${picked.id}` : 'sportsvyn']: live.rows } });
  // A TEST run's columns are its own contests' labels (TEST RD 1, TEST RD 2), keyed the
  // way runBoard keys a preview round (meta.roundIndex), not WC/DIV/CONF/SB.
  const columns = (g.preview ? previewColumns(sport, tests) : null)
    ?? roundColumnsFor(sport).map((c) => ({ ...c, short: cfpShort(c.round, sport) }));
  // ?round= is the round the row links open to; a value that is not a column is no choice.
  const round = roundFromParam(columns, q.round);
  // JOIN-FIRST: a member of this league with no six this round gets ONE line at the top (to the join step); nobody
  // else without a six is listed (the board reads only the league's own sixes).
  const jfOn = await joinFirstOn(sport);
  const notIn = picked && g.uid != null && g.contest && !g.contest.settled && jfOn
    ? notInRoundHref(sc.base, { on: true, leagueId: picked.id, open: g.access?.enter !== false && await roundJoinable(g.contest.id, { now }).catch((e) => { console.error('[run board] joinable', e?.message); return false; }),
      entry: (await myLeagueEntries(g.uid, g.contest).catch((e) => { console.error('[run board] my entries', e?.message); return new Map(); })).get(picked.id) })
    : null;
  // A TEST run counts its own rounds (2 for NFL TEST), not the real four (3 Dec).
  const roundsLeft = g.preview && tests.length ? previewRoundsLeft(tests) : runSport(sport).rounds.length - done.length;

  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="board" title="Board" preview={g.preview} practice={g.practice} sport={sport} sub="One six a round, on every board you are on." />
        {notIn ? <Link className="rj-notin" href={notIn} data-not-in-round={picked.id}>{NOT_IN_ROUND_LINE}</Link> : null}
        {live.liveContestId != null ? <LiveRefresh everyMs={60_000} /> : null}
        <CfpBoard rows={live.rows} columns={columns} boards={boards} picked={picked} viewerId={g.uid}
          roundsLeft={roundsLeft} preview={g.preview} practice={g.practice} liveRound={live.liveRound} round={round} base={sc.base}
          sport={sport} signinHref={g.signinHref} joinFirst={jfOn} />
      </div>
      <SiteFooter />
    </div>
  );
}
