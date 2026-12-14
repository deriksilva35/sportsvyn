/**
 * /run/cfp/join - JOIN-FIRST, THE RUN (mock Join4, Part A's Join3 pattern): where a league join lands.
 *
 *   ?league=<id>     YOUR SIX FOR THIS LEAGUE: "Add my six" (linked to the Sportsvyn six) or "Pick a different six"
 *                    (its own six and burned list), and - for a reader not in it - "Also enter the Sportsvyn contest?"
 *                    with nothing preselected. The league must be one of the reader's Run leagues (else 404). Already
 *                    in it this round -> Your six on that league.
 *   ?to=sportsvyn    ENTER the Sportsvyn contest (already in -> Your six).
 * Nothing is entered on render: every entry is a tap, a server action, the server's rule. Without migration 162 this
 * page is not part of the game: it sends the reader to Your six as before (?joined= keeps its banner).
 */

import { notFound, redirect } from 'next/navigation';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import CfpHead from '@/components/run/cfp/CfpHead';
import RunJoinStep, { RunSportsvynStep } from '@/components/run/cfp/RunJoinStep';
import { CFP_SPORT } from '@/lib/run/cfpView';
import { screenOf } from '@/lib/run/footballScreens';
import { runView } from '@/lib/run/entry';
import { leagueParam, sixHref } from '@/lib/run/contestView';
import { cfpGate } from '../gate';
import { runContests } from '../contests';
import '../cfp.css';
import '../../../bracket/cfp/join.css';
import '../runjoin.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Join · The Run · CFP - Sportsvyn' };

export default async function RunJoinPage({ searchParams, sport = CFP_SPORT }) {
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const asked = leagueParam(q.league);
  const toSv = q.to === 'sportsvyn';
  const g = await cfpGate(`${sc.base}/join${asked != null ? `?league=${asked}` : toSv ? '?to=sportsvyn' : ''}`, { sport });
  if (g.uid == null) redirect(g.signinHref);
  const contest = g.contest;
  const jf = await runContests(g.uid, contest, sport, null);
  if (!jf.on) redirect(asked != null ? `${sc.base}?joined=${asked}` : sc.base);
  if (!contest) redirect(sc.base);
  const now = new Date();
  const view = await runView(g.uid, contest, { now, withPool: false }).catch((e) => { console.error('[run join] view', e?.message); return null; });
  const open = g.access.enter && view?.phase === 'open';

  let body;
  if (asked != null) {
    const lg = jf.list.find((l) => l.id === asked);
    if (!lg) notFound();
    if (jf.mine.has(asked)) redirect(sixHref(sc.base, { league: asked }));
    const svFilled = jf.sv ? (view?.slots ?? []).filter((s) => s.playerId != null).length : 0;
    body = open ? <RunJoinStep base={sc.base} contestId={contest.id} league={lg} inSportsvyn={jf.sv} svFilled={svFilled} />
      : <p className="cf-note" data-not-yet="1">This round is not open to join - your league can pick from the next round.</p>;
  } else if (toSv) {
    if (jf.sv) redirect(sc.base);
    body = open ? <RunSportsvynStep base={sc.base} contestId={contest.id} />
      : <p className="cf-note" data-not-yet="1">This round is not open to join.</p>;
  } else {
    redirect(sc.base);
  }

  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="five" title="Join" preview={g.preview} sport={sport} sub="One six per contest per round." />
        {body}
      </div>
      <SiteFooter />
    </div>
  );
}
