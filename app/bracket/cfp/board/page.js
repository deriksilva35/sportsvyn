/**
 * /bracket/cfp/board?league=<id> - the board: Sportsvyn is everyone (house included, marked, never
 * a prize), a league or crew chip is that league's board. JOIN-FIRST: each board ranks only the brackets
 * entered in its contest; a reader with none there is offered its JOIN. The same YOUR
 * BOARDS control as The Run. What a row shows - the champion, the title guess, the link to a
 * bracket - is what the engine's bracketBoard sent: another reader's only after the lock.
 */

import { cookies } from 'next/headers';
import { resolveBoard } from '@/lib/leagues/boardScope';
import { boardCookieName } from '@/lib/boards/defaultBoard';
import { notFound } from 'next/navigation';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import BracketHead from '@/components/bracketGame/BracketHead';
import BracketBoard from '@/components/bracketGame/BracketBoard';
import LeagueEntryChooser from '@/components/bracketGame/LeagueEntryChooser';
import { bracketGate } from '../gate';
import { readContest, loadBoard } from '../load';
import '../../../run/cfp/cfp.css';
import '../../../run/cfp/boards.css';
import '../bracket.css';
import '../entries.css';
import '../join.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Board · The Bracket · CFP - Sportsvyn' };

export default async function BracketBoardPage({ searchParams }) {
  const q = (await searchParams) ?? {};
  const g = await bracketGate('/bracket/cfp/board');
  const now = new Date();
  const contest = await readContest(now);
  // THE DEFAULT BOARD (15 Dec): the link, else the remembered choice, else the newest private league, else Sportsvyn.
  const choice = await resolveBoard(g.uid, q.league ?? null, { game: 'bracket', sport: 'cfb', remembered: (await cookies()).get(boardCookieName('bracket', 'cfb'))?.value });
  const b = contest ? await loadBoard(g, contest, choice.param, now) : null;
  if (b?.missing) notFound();

  return (
    <div className="cfp">
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <BracketHead tab="board" title="BOARD" adminOnly={g.adminOnly} />
        {b ? (
          <BracketBoard rows={b.rows} me={b.me} boards={b.boards} picked={b.picked} viewerId={g.uid}
            signinHref={g.signinHref} total={b.total} players={b.players} locked={b.locked} maxPoints={b.maxPoints} rules={b.rules}
            chooser={b.chooser ? <LeagueEntryChooser {...b.chooser} /> : null} join={b.join} />
        ) : (
          <p className="cf-note" data-no-contest="1">The board opens with the bracket, as soon as the 12 playoff teams are set.</p>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
