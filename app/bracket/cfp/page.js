/**
 * /bracket/cfp - The Bracket · CFP, screen 1: fill your bracket.
 *
 * GATED (app/bracket/cfp/gate.js): BRACKET_CFP=on opens it to everyone, otherwise the admin
 * account, and a 404 for anyone else. AFTER THE LOCK there is nothing to fill: the reader goes
 * to their bracket (or, signed out, the board). Signed out BEFORE the lock the bracket is
 * shown read-only with a sign-in that returns here.
 *
 * MANY BRACKETS (migration 160): a player holds up to five; ?b=<entryId> picks the one being edited (default: the
 * primary) and survives the toggle; BracketSwitcher renames / deletes / makes primary / adds one. Before the
 * migration is applied the switcher is hidden and there is the one legacy bracket.
 *
 * PICKS | BRACKET (7 Dec 2026): a signed-in reader with a saved entry gets a toggle under the tabs.
 * Bracket is their own tree (the /bracket/cfp/me view) with "Edit picks" back to Picks. No ?view:
 * Picks while fewer than all the games are saved, Bracket once every game is (BracketViewToggle viewFor).
 */

import { notFound, redirect } from 'next/navigation';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import BracketHead from '@/components/bracketGame/BracketHead';
import BracketPicker from '@/components/bracketGame/BracketPicker';
import BracketTree from '@/components/bracketGame/BracketTree';
import BracketViewToggle, { viewFor, viewHref } from '@/components/bracketGame/BracketViewToggle';
import BracketSwitcher from '@/components/bracketGame/BracketSwitcher';
import { progress } from '@/lib/bracketGame/picks';
import { parseEntryId } from '@/lib/bracketGame/hrefs';
import { bracketGate } from './gate';
import { readContest, isLocked, loadPick, loadTree } from './load';
import '../../run/cfp/cfp.css';
import './bracket.css';
import './entries.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The Bracket · CFP - Sportsvyn' };

export default async function BracketPickPage({ searchParams }) {
  const g = await bracketGate('/bracket/cfp');
  const now = new Date();
  const contest = await readContest(now);
  if (contest && isLocked(contest, now)) redirect(g.uid != null ? '/bracket/cfp/me' : '/bracket/cfp/board');
  const q = (await searchParams) ?? {};
  // ?b= IS STRICT: it must name one of the reader's own brackets; junk, someone else's, or any ?b= signed out is a 404.
  const askedB = q.b !== undefined;
  const wanted = parseEntryId(q.b);
  if (askedB && (wanted == null || g.uid == null || !contest)) notFound();
  const data = contest ? await loadPick(g, contest, now, wanted) : null;
  if (askedB && data?.current?.id !== wanted) notFound();
  const entryId = data?.current?.id ?? null;
  // A signed-in reader with no bracket yet still sees the switcher (their first save files 'My bracket').
  const brackets = data?.multi && g.uid != null && data.canEdit
    ? (data.brackets.length ? data.brackets : [{ id: null, name: 'My bracket', primary: true, made: 0, total: contest.shape.slots.length }])
    : [];
  const total = contest ? contest.shape.slots.length : null;
  // THE TOGGLE: only for a signed-in reader who has saved at least one pick (there is a bracket to draw)
  const made = data ? progress(contest.shape, data.picks).made : 0;
  const toggle = data != null && g.uid != null && made > 0;
  const view = toggle ? viewFor(made, total, q.view ?? null) : 'picks';
  const tree = view === 'bracket' ? await loadTree(g, contest, 'me', now, entryId) : null;
  const showTree = tree?.kind === 'ok';

  return (
    <div className="cfp">
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <BracketHead tab="bracket" title={showTree ? 'YOUR BRACKET' : 'FILL YOUR BRACKET'} adminOnly={g.adminOnly}
          sub={data ? `${showTree ? `${made} of ${total} picked` : `Pick all ${total} games`}. Locks ${data.locksLabel}` : 'Opens when the playoff field is set.'} />
        {brackets.length ? <BracketSwitcher brackets={brackets} currentId={entryId} max={data.max} view={q.view ?? null} canEdit={data.canEdit} /> : null}
        {toggle ? <BracketViewToggle view={showTree ? 'bracket' : 'picks'} entryId={entryId} /> : null}
        {showTree ? (
          <BracketTree {...tree.props} editHref={data.canEdit ? viewHref('picks', entryId) : null} />
        ) : data ? (
          <BracketPicker key={entryId ?? 'one'} entryId={entryId} shape={data.shape} fieldPairs={data.fieldPairs} teams={data.teams} games={data.games}
            picks={data.picks} tb={data.tb} nudgeWhen={data.nudgeWhen} canEdit={data.canEdit} signinHref={g.signinHref} />
        ) : (
          <p className="cf-note" data-no-contest="1">The bracket opens as soon as the 12 playoff teams and their seeds are set. Check back then.</p>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
