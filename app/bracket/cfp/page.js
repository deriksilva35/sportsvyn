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
 * JOIN-FIRST (migration 161): a bracket plays only in the contests it was put in. A reader with NO bracket - signed
 * out included - gets THE GAME PAGE here (ContestsHub, the same as /bracket/cfp/join): the Sportsvyn contest and
 * their leagues, each joined on purpose. With a bracket, the strip under the switcher (BracketContests) says where
 * it plays and edits that; after a save in the Sportsvyn contest it offers the reader's leagues too (Join2).
 *
 * PICKS | BRACKET (7 Dec 2026): a signed-in reader with a saved entry gets a toggle under the tabs.
 * Bracket is their own tree (the /bracket/cfp/me view) with "Edit picks" back to Picks. No ?view:
 * Picks while fewer than all the games are saved, Bracket once every game is (BracketViewToggle viewFor).
 */

import { resolveShellMode, simViewport } from '@/lib/shell/shell';
import GotLeagueCodeGate from '@/components/leagues/GotLeagueCodeGate';
import { notFound, redirect } from 'next/navigation';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import BracketHead from '@/components/bracketGame/BracketHead';
import BracketPicker from '@/components/bracketGame/BracketPicker';
import BracketTree from '@/components/bracketGame/BracketTree';
import BracketViewToggle, { viewFor, viewHref } from '@/components/bracketGame/BracketViewToggle';
import BracketSwitcher from '@/components/bracketGame/BracketSwitcher';
import BracketContests from '@/components/bracketGame/BracketContests';
import ContestsHub from '@/components/bracketGame/ContestsHub';
import { hubHead } from '@/lib/bracketGame/hrefs';
import { progress } from '@/lib/bracketGame/picks';
import { parseEntryId } from '@/lib/bracketGame/hrefs';
import { bracketGate } from './gate';
import { readContest, isLocked, loadPick, loadTree, loadContests } from './load';
import '../../run/cfp/cfp.css';
import './bracket.css';
import './entries.css';
import './join.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The Bracket · CFP - Sportsvyn' };


// Shell mode opts into viewport-fit:cover so the safe-area insets resolve (15 Dec, the Duo); the web keeps the root viewport.
export async function generateViewport() {
  return simViewport(await resolveShellMode());
}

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
  // THE GAME PAGE: no bracket yet (or signed out) -> the contests to join, never an automatic entry.
  const hub = data?.multi === true && !askedB && (g.uid == null || data.brackets.length === 0);
  const contests = data?.multi === true && (hub || g.uid != null) ? await loadContests(g, contest) : null;
  if (hub) {
    const head = hubHead(contests.total, contests.locksLabel);
    return (
      <div className="cfp">
        <GlobalHeaderServer activeNav="games" />
        <div className="cf-wrap">
          <BracketHead tab="bracket" title={head.title} sub={head.sub} adminOnly={g.adminOnly} />
          <GotLeagueCodeGate userId={g.uid} />
          <ContestsHub signedIn={g.uid != null} signinHref={g.signinHref} canEdit={data.canEdit} hasBrackets={false}
            sportsvyn={contests.sportsvyn} leagues={contests.leagues} />
        </div>
        <SiteFooter />
      </div>
    );
  }
  const cur = data?.current ?? null;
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
        <GotLeagueCodeGate userId={g.uid} />
        {brackets.length ? <BracketSwitcher brackets={brackets} currentId={entryId} max={data.max} view={q.view ?? null} canEdit={data.canEdit} /> : null}
        {contests && cur?.id != null ? (
          <BracketContests key={cur.id} entryId={cur.id} name={cur.name} inSportsvyn={cur.inSportsvyn === true} leagueIds={cur.leagueIds ?? []}
            sportsvyn={contests.sportsvyn} leagues={contests.leagues} canEdit={data.canEdit} />
        ) : null}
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
