/**
 * /run/cfp - The Run · CFP, screen 1: your six.
 *
 * GATED (app/run/cfp/gate.js): RUN_CFP=on opens it to everyone; otherwise the
 * admin account, or a house persona on a preview round, and a 404 for anyone
 * else. NEVER A 404 FOR "NO ROUND YET" once let in: the strip and the empty
 * six say when it opens.
 */

import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { runView } from '@/lib/run/entry';
import { leaguesForBoard } from '@/lib/leagues/boardScope';
import { runBoardOptions } from '@/lib/run/boardRanks';
import { cfpStripFor, burnedList } from '@/lib/run/cfp';
import { fiveSlots, cfpShort, roundTitle, CFP_SPORT } from '@/lib/run/cfpView';
import { runSport, seasonNowFor } from '@/lib/run/sports';
import { screenOf } from '@/lib/run/footballScreens';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpFive from '@/components/run/cfp/CfpFive';
import { joinedLeague } from '@/lib/leagues/gameHeadline';
import Link from 'next/link';
import { cfpGate } from './gate';
import './cfp.css';
import './boards.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The Run · CFP - Sportsvyn' };

// `sport` is how /run/nfl renders these same screens (app/run/nfl/*); Next passes
// only { params, searchParams }, so the CFP route is the default.
export default async function CfpFivePage({ searchParams, sport = CFP_SPORT } = {}) {
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const g = await cfpGate(sc.base, { sport });
  const now = new Date();
  const contest = g.contest;
  const [view, strip, burned, leagues] = await Promise.all([
    contest ? runView(g.uid, contest, { now }).catch(() => null) : null,
    cfpStripFor(contest, { season: g.season ?? seasonNowFor(sport, now), tz: g.tz ?? undefined, sport }).catch(() => []),
    burnedList(g.uid, contest, { now }).catch(() => []),
    leaguesForBoard(g.uid, 'run', sport),
  ]);
  const spec = runSport(sport);
  const slots = fiveSlots(view);
  const roundLabel = view?.contest ? roundTitle(view.contest, sport) : null;
  const canEnter = g.access.enter && view?.phase === 'open';
  // Each board with the reader's rank on it: the Board page's own standings (lib/run/boardRanks.js).
  const boards = await runBoardOptions(g.uid, leagues, { sport, base: sc.base, season: g.season ?? seasonNowFor(sport, now), preview: g.preview, now });
  // JUST JOINED (join-roundtrip): /j/ lands here with ?joined=<id>. Named only when
  // it is one of the reader's own leagues on this board - never from the id alone.
  // With no round yet the card has no button: the header says when it opens, the strip has the dates.
  const joined = joinedLeague(q.joined, leagues);

  return (
    <div className="cfp" data-mode={g.access.mode} data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="five" title="Your six" preview={g.preview} sport={sport}
          sub={view ? `${roundLabel ?? 'This round'} · ${spec.slots.map((s) => spec.slotLabel[s]).join(', ')}` : sc.opens} />
        {joined && (
          <section className="cf-card" data-joined-league={joined.id} style={{ padding: '14px', margin: '0 0 14px' }}>
            <p className="cf-note" style={{ margin: '0 0 6px' }}><b>You&rsquo;re in {joined.name}.</b></p>
            <div className="cf-sec" style={{ margin: '0 0 4px' }}><h2>{sc.eyebrow}</h2></div>
            <p className="cf-note" style={{ margin: '0 0 12px' }}>Pick {spec.slots.length} players each round. Your six counts on the {joined.name} board.</p>
            {canEnter
              ? <Link className="cf-btn wide" href={`${sc.base}/pick`} data-set-six>Set your six</Link>
              : view ? <p className="cf-note" style={{ margin: 0 }}>This round is locked - your next six opens with the next round.</p> : null}
          </section>
        )}
        {view ? (
          <CfpFive contestId={view.contest.id} roundLabel={roundLabel} slots={slots} strip={strip} base={sc.base}
            burned={burned.map((b) => ({ ...b, short: cfpShort(b.round, sport) }))} boards={boards} sport={sport}
            canEnter={canEnter} signedIn={g.uid != null} signinHref={g.signinHref}
            phase={view.phase} total={view.total} preview={g.preview} />
        ) : (
          <CfpFive strip={strip} slots={slots} boards={boards} canEnter={false} base={sc.base} sport={sport}
            signedIn={g.uid != null} signinHref={g.signinHref} />
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
