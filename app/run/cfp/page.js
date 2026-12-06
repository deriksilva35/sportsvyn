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
import { cfpGate } from './gate';
import './cfp.css';
import './boards.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The Run · CFP - Sportsvyn' };

// `sport` is how /run/nfl renders these same screens (app/run/nfl/*); Next passes
// only { params, searchParams }, so the CFP route is the default.
export default async function CfpFivePage({ sport = CFP_SPORT } = {}) {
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

  return (
    <div className="cfp" data-mode={g.access.mode} data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="five" title="Your six" preview={g.preview} sport={sport}
          sub={view ? `${roundLabel ?? 'This round'} · ${spec.slots.map((s) => spec.slotLabel[s]).join(', ')}` : sc.opens} />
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
