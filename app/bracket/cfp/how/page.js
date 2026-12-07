/**
 * /bracket/cfp/how - the rules, generated from the bracket's shape (components/bracketGame/BracketHow.js).
 * Before the contest exists it reads the CFP shape itself, so the page is never empty.
 */

import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import BracketHead from '@/components/bracketGame/BracketHead';
import BracketHow from '@/components/bracketGame/BracketHow';
import { cfpShape } from '@/lib/bracketGame/shape';
import { bracketGate } from '../gate';
import { readContest, lockLabel } from '../load';
import '../../../run/cfp/cfp.css';
import '../bracket.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'How it works · The Bracket · CFP - Sportsvyn' };

export default async function BracketHowPage() {
  const g = await bracketGate('/bracket/cfp/how');
  const contest = await readContest();
  return (
    <div className="cfp">
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <BracketHead tab="how" title="HOW IT WORKS" adminOnly={g.adminOnly} sub="Pick every game of the playoff, once, before it starts." />
        <BracketHow shape={contest?.shape ?? cfpShape()} lockLabel={lockLabel(contest, g.tz)} />
      </div>
      <SiteFooter />
    </div>
  );
}
