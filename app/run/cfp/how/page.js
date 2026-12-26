/**
 * /run/cfp/how - screen 6, How it works: the rules and the scoring card,
 * both generated (lib/run/cfpView.js cfpRules / scoringCard - the card is the
 * Weekly's PPR table in lib/fantasy/scoring.js, never retyped).
 */

import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpHow from '@/components/run/cfp/CfpHow';
import { cfpRules, scoringCard, CFP_SPORT } from '@/lib/run/cfpView';
import { screenOf } from '@/lib/run/footballScreens';
import { cfpGate } from '../gate';
import '../cfp.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'How it works · The Run · CFP - Sportsvyn' };

export default async function CfpHowPage({ sport = CFP_SPORT } = {}) {
  const sc = screenOf(sport);
  const g = await cfpGate(`${sc.base}/how`, { sport });
  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="how" title="How it works" preview={g.preview} practice={g.practice} sport={sport} sub="Six players a round, through the whole playoff." />
        <CfpHow rules={cfpRules(sport)} card={scoringCard()} />
      </div>
      <SiteFooter />
    </div>
  );
}
