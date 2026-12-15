/**
 * /bracket/cfp/join - JOIN-FIRST (Derik, 9 Dec): the contests you play The Bracket in.
 *
 *   no query          THE GAME PAGE (mock Join1): the Sportsvyn contest card and YOUR LEAGUES, each with its JOIN.
 *                     /bracket/cfp shows the same hub to a reader with no bracket yet (signed out included).
 *   ?league=<id>      PICK YOUR BRACKET FOR THIS LEAGUE (mock Join3): where every league join lands
 *                     (lib/leagues/gameHeadline.js joinedHref) and a league row's JOIN goes. The league must be one
 *                     the reader is in that plays The Bracket, else 404 (the same strict rule as ?league= elsewhere).
 *   ?to=sportsvyn     the same step for the Sportsvyn contest, for a reader who already has brackets.
 * Nothing here enters anything on render: every placement is a tap, a server action, and the server's rule.
 * After the lock there is nothing to join: the board.
 */

import { resolveShellMode, simViewport } from '@/lib/shell/shell';
import { notFound, redirect } from 'next/navigation';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import BracketHead from '@/components/bracketGame/BracketHead';
import ContestsHub from '@/components/bracketGame/ContestsHub';
import { hubHead } from '@/lib/bracketGame/hrefs';
import EnterContest from '@/components/bracketGame/EnterContest';
import { bracketGate } from '../gate';
import { readContest, isLocked, loadContests, bracketsForStep } from '../load';
import '../../../run/cfp/cfp.css';
import '../bracket.css';
import '../entries.css';
import '../join.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Contests · The Bracket · CFP - Sportsvyn' };

import { joinedBannerText } from '@/lib/leagues/joinedBanner';


// Shell mode opts into viewport-fit:cover so the safe-area insets resolve (15 Dec, the Duo); the web keeps the root viewport.
export async function generateViewport() {
  return simViewport(await resolveShellMode());
}

export default async function BracketJoinPage({ searchParams }) {
  const g = await bracketGate('/bracket/cfp/join');
  const now = new Date();
  const contest = await readContest(now);
  if (!contest || isLocked(contest, now)) redirect('/bracket/cfp/board');
  const q = (await searchParams) ?? {};
  const askedLeague = q.league !== undefined;
  const toSv = q.to === 'sportsvyn';
  if ((askedLeague || toSv) && g.uid == null) redirect(g.signinHref);
  const c = await loadContests(g, contest);
  // Before migrations 160 + 161 there is one bracket, in the Sportsvyn contest, as before: nothing to join here.
  if (!c.multi) redirect('/bracket/cfp');
  const canEdit = g.access.enter;

  let step = null;
  let inBanner = null;
  if (askedLeague) {
    const lg = c.leagues.find((l) => String(l.id) === String(Array.isArray(q.league) ? q.league[0] : q.league));
    if (!lg) notFound();
    // Back from the auto-join (/j/<key>/join): "You're in <league> ✓" above the step (15 Dec).
    inBanner = joinedBannerText(q.in, lg);
    step = { kind: 'league', id: lg.id, name: lg.crew ? `${lg.name} · Crew` : lg.name, rulesLine: lg.rulesLine, cap: lg.cap, used: lg.used, sv: { cap: c.sportsvyn.cap, used: c.sportsvyn.used } };
  } else if (toSv) {
    step = { kind: 'sportsvyn', id: null, name: 'The Sportsvyn contest', rulesLine: null, cap: c.sportsvyn.cap, used: c.sportsvyn.used };
  }
  const brackets = g.uid != null ? await bracketsForStep(g.uid, contest, c.multi) : [];
  const head = hubHead(c.total, c.locksLabel);

  return (
    <div className="cfp">
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        {inBanner ? <p className="cf-card cf-note" role="status" data-joined-banner style={{ padding: '12px 14px', margin: '0 0 14px' }}><b>{inBanner}</b></p> : null}
        {step ? (
          canEdit ? <EnterContest target={step} joined={step.kind === 'league'} brackets={brackets} total={c.total} />
            : <p className="cf-note" data-not-yet="1">The Bracket is not open yet.</p>
        ) : (
          <>
            <BracketHead tab="bracket" title={head.title} sub={head.sub} adminOnly={g.adminOnly} />
            <ContestsHub signedIn={g.uid != null} signinHref={g.signinHref} canEdit={canEdit} hasBrackets={brackets.length > 0}
              sportsvyn={c.sportsvyn} leagues={c.leagues} />
          </>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
