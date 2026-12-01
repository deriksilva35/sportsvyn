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
import { myLeagues } from '@/lib/leagues/core';
import { cfpStripFor, burnedList } from '@/lib/run/cfp';
import { fiveSlots, cfpShort, CFP_SPORT } from '@/lib/run/cfpView';
import { runSport, seasonNowFor } from '@/lib/run/sports';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpFive from '@/components/run/cfp/CfpFive';
import { cfpGate } from './gate';
import './cfp.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The Run · CFP - Sportsvyn' };

export default async function CfpFivePage() {
  const g = await cfpGate('/run/cfp');
  const now = new Date();
  const contest = g.contest;
  const [view, strip, burned, leagues] = await Promise.all([
    contest ? runView(g.uid, contest, { now }).catch(() => null) : null,
    cfpStripFor(contest, { season: g.season ?? seasonNowFor(CFP_SPORT, now), tz: g.tz ?? undefined }).catch(() => []),
    burnedList(g.uid, contest, { now }).catch(() => []),
    g.uid == null ? [] : myLeagues(g.uid).catch(() => []),
  ]);
  const spec = runSport(CFP_SPORT);
  const slots = fiveSlots(view);
  const roundLabel = view?.contest?.round ? spec.roundLabel[view.contest.round] : null;
  const canEnter = g.access.enter && view?.phase === 'open';
  const boards = [
    { key: 'sportsvyn', name: 'Sportsvyn', href: '/run/cfp/board' },
    ...leagues.map((l) => ({ key: `league-${l.id}`, name: l.name, href: `/run/cfp/board?league=${l.id}` })),
  ];

  return (
    <div className="cfp" data-mode={g.access.mode}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="five" title="Your six" preview={g.preview}
          sub={view ? `${roundLabel ?? 'This round'} · ${spec.slots.map((s) => spec.slotLabel[s]).join(', ')}` : 'Opens with the first round of the College Football Playoff.'} />
        {view ? (
          <CfpFive contestId={view.contest.id} roundLabel={roundLabel} slots={slots} strip={strip}
            burned={burned.map((b) => ({ ...b, short: cfpShort(b.round) }))} boards={boards}
            canEnter={canEnter} signedIn={g.uid != null} signinHref={g.signinHref}
            phase={view.phase} total={view.total} />
        ) : (
          <CfpFive strip={strip} slots={slots} boards={boards} canEnter={false}
            signedIn={g.uid != null} signinHref={g.signinHref} />
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
