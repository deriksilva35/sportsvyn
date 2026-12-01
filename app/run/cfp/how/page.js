/**
 * /run/cfp/how - screen 6, How it works: the five rules and the scoring card,
 * both generated (lib/run/cfpView.js cfpRules / scoringCard - the card is the
 * Weekly's PPR table in lib/fantasy/scoring.js, never retyped).
 */

import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpHow from '@/components/run/cfp/CfpHow';
import { cfpGate } from '../gate';
import '../cfp.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'How it works · The Run · CFP - Sportsvyn' };

export default async function CfpHowPage() {
  const g = await cfpGate('/run/cfp/how');
  return (
    <div className="cfp">
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="how" title="How it works" preview={g.preview} sub="Five players a round, through the whole playoff." />
        <CfpHow />
      </div>
      <SiteFooter />
    </div>
  );
}
