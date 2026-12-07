/**
 * /bracket/cfp - The Bracket · CFP, screen 1: fill your bracket.
 *
 * GATED (app/bracket/cfp/gate.js): BRACKET_CFP=on opens it to everyone, otherwise the admin
 * account, and a 404 for anyone else. AFTER THE LOCK there is nothing to fill: the reader goes
 * to their bracket (or, signed out, the board). Signed out BEFORE the lock the bracket is
 * shown read-only with a sign-in that returns here.
 */

import { redirect } from 'next/navigation';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import BracketHead from '@/components/bracketGame/BracketHead';
import BracketPicker from '@/components/bracketGame/BracketPicker';
import { bracketGate } from './gate';
import { readContest, isLocked, loadPick } from './load';
import '../../run/cfp/cfp.css';
import './bracket.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The Bracket · CFP - Sportsvyn' };

export default async function BracketPickPage() {
  const g = await bracketGate('/bracket/cfp');
  const now = new Date();
  const contest = await readContest(now);
  if (contest && isLocked(contest, now)) redirect(g.uid != null ? '/bracket/cfp/me' : '/bracket/cfp/board');
  const data = contest ? await loadPick(g, contest, now) : null;
  const total = contest ? contest.shape.slots.length : null;

  return (
    <div className="cfp">
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <BracketHead tab="bracket" title="FILL YOUR BRACKET" preview={g.preview}
          sub={data ? `Pick all ${total} games. Locks ${data.locksLabel}` : 'Opens when the playoff field is set.'} />
        {data ? (
          <BracketPicker shape={data.shape} fieldPairs={data.fieldPairs} teams={data.teams} games={data.games}
            picks={data.picks} tb={data.tb} nudgeWhen={data.nudgeWhen} canEdit={data.canEdit} signinHref={g.signinHref} />
        ) : (
          <p className="cf-note" data-no-contest="1">The bracket opens as soon as the 12 playoff teams and their seeds are set. Check back then.</p>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
