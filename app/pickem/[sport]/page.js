/**
 * /pickem/nfl, /pickem/cfb - the living board, one sport at a time (relay 2c
 * item 6). Everything below is app/pickem/page.js's own contract, unchanged:
 * frames 1 and 2 are ONE page (each game seals at its own kickoff), frame 3
 * is the settled receipt, and NEVER A 404 for "no board yet" - only an
 * unknown SPORT segment 404s, not an unopened board.
 *
 * SIGN-IN LAW: shell signed-out rides to the sign-in form with THIS sport's
 * own destination; WEB signed-out sees the board read-only (games are public
 * schedule facts) with one sign-in primary where the savebar sits - no picks
 * leave or arrive without a session.
 *
 * SEALED PER-GAME: the payload carries the viewer's own picks and nothing of
 * anyone else's - lib/pickem/entry owns that wire, pinned by leak test.
 */

import { pageCatch } from '@/lib/games/lobbySection';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { auth } from '@/auth';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { resolveShellMode, simViewport } from '@/lib/shell/shell';
import { requireSignInInShell } from '@/lib/shell/signedOut';
import { shellSigninHref } from '@/lib/shell/signinHref';
import { pickemBoardView, PICKEM_SPORTS, pickemCardData } from '@/lib/pickem/entry';
import { boardPlan } from '@/lib/pickem/create';
import { NBA_THIN_NIGHT } from '@/lib/nba/dayPickem';
import { preOpenHeadline } from '@/lib/pickem/view';
import { plannedBoardNumberFor } from '@/lib/pickem/sequence';
import { sql } from '@/lib/db';
import PickemBoard from '@/components/pickem/PickemBoard';
import ConfidenceBoard from '@/components/pickem/ConfidenceBoard';
import PickemGrade from '@/components/pickem/PickemGrade';
import VoidAllLabel from '@/components/games/VoidAllLabel';
import { GAME_NAMES } from '@/lib/games/lobby';
import { pickemBoardLeaderboard } from '@/lib/games/leaderboard';
import { pickemTable } from '@/lib/games/read';
import { mySeason } from '@/lib/pickem/seasonPct';
import { userHasHandle } from '@/lib/onboarding';
import StandaloneDate from '@/components/StandaloneDate';
import StandaloneDateOnly from '@/components/StandaloneDateOnly';
import { ViewerTzProvider } from '@/components/time/ViewerTz';
import { readViewerTz } from '@/lib/gridiron/serverTz';
import '../../games/games.css';
import '../pickem.css';
import '../confidence.css';
import '@/components/games/grade.css';
import SportSwitch from '@/components/pickem/SportSwitch';
import '../../boards/board.css';
import { boardScope } from '@/lib/leagues/boardScope';
import { formatAt } from '@/lib/leagues/pickFormat';
import { leagueChips } from '@/lib/boards/view';
import { isPlaceholderKickoff } from '@/lib/mlb/kickoffTbd';

// ONE TIME ZONE PER SCREEN (relay 3b item 2) - see app/weekly/page.js. Every
// clock this page renders goes through StandaloneDate/StandaloneTime.

export const dynamic = 'force-dynamic';

export async function generateViewport() {
  return simViewport(await resolveShellMode());
}

// THE ROUTE'S SPORTS: the two football boards, and the daily NBA board
// (lib/nba/dayPickem.js). NBA is NOT in PICKEM_SPORTS - that list is the
// football pair the bare /pickem redirect and the sport switch choose between,
// and a board that opens every day would win that race every day.
const ROUTE_SPORTS = [...PICKEM_SPORTS, 'nba'];

export async function generateMetadata({ params }) {
  const { sport } = await params;
  if (!ROUTE_SPORTS.includes(sport)) return { title: `${GAME_NAMES.pickem} - Sportsvyn` };
  return { title: `${GAME_NAMES.pickem} ${sport.toUpperCase()} - Sportsvyn` };
}

export default async function PickemSportPage({ params, searchParams }) {
  const { sport } = await params;
  // THE ONLY TWO SPORTS THIS BOARD KNOWS (relay 2c item 6) - a third
  // segment 404s rather than silently rendering an empty/global board.
  if (!ROUTE_SPORTS.includes(sport)) notFound();

  const session = await auth();
  const userId = session?.user?.id ?? null;
  const sp = (await searchParams) ?? {};
  const isShell = await resolveShellMode();
  const dest = `/pickem/${sport}`;
  requireSignInInShell({ isShell, userId, dest });

  const uid = userId == null ? null : Number(userId);
  const now = new Date();
  // The reader's zone (sv_tz): the board's times AND its day headings paint in
  // it from the first byte (components/time/ViewerTz.js).
  const tz = await readViewerTz();
  const view = await pickemBoardView(uid, { sport, now }).catch(() => ({ phase: 'preopen', contest: null, games: [] }));
  // BOTH BOARDS' STATE, for the switch. A sport with no current board is
  // simply absent, and one board renders no switch at all.
  // THE NBA BOARD HAS NO SWITCH: it is one sport's day, not one of a pair.
  const boards = sport === 'nba' ? [] : (await Promise.all(PICKEM_SPORTS.map(async (s) => {
    const d = await pickemCardData(uid, { sport: s, now }).catch(pageCatch('/pickem/[sport]:pickemCardData', { service: 'page', route: '/pickem/[sport]' }));
    return d ? { sport: s, pickedOpen: d.pickedOpen, pickable: d.pickable, settled: Boolean(d.settled) } : null;
  }))).filter(Boolean);
  const sportSwitch = <SportSwitch boards={boards} sport={sport} />;
  // AGAINST THE SPREAD (S3): ?league= picks one of the reader's own leagues; if it
  // scores this board against the spread, the sheet shows the frozen lines.
  // A ?league= that is not on THIS board's list (a crew, or a league that plays Pick'em for this sport) is
  // no board at all: 404, checked here at the top so it is a real status, not a streamed one.
  const leagueScope = sp.league != null ? await boardScope(uid, sp.league, { game: 'pickem', sport }) : null;
  if (leagueScope?.missing) notFound();
  const atsScope = view.phase === 'living' ? leagueScope : null;
  const ats = Boolean(atsScope?.picked) && view.contest?.locksAt != null && formatAt(atsScope.picked, view.contest.locksAt) === 'ats';
  const hasHandle = await userHasHandle(uid, sql);
  // THE SEASON LINE (v2 reader ruling b). One call to the table the lobby
  // already computes, narrowed to this sport, and then the reader's own row out
  // of it. .catch(() => null) for the same reason the records and the line have
  // one: a season aggregate that cannot be read must not take the board down,
  // and a reader with no settled board yet correctly has no line at all.
  const season = mySeason(
    await pickemTable(uid, { sport }).catch(pageCatch('/pickem/[sport]:pickemTable', { service: 'page', route: '/pickem/[sport]' })),
    uid,
  );

  return (
    <>
      <GlobalHeaderServer activeNav="games" />
      <main className="lob pk-main" data-surface="ink">
        <ViewerTzProvider tz={tz}>
        <Link className="appcrumb" href="/games">&larr; Games</Link>

        {/* The switch rides with the board when there is one; on the other
            two phases it sits at the top so it never disappears. */}
        {view.phase !== 'living' && sportSwitch}
        {view.phase === 'preopen' && <PreOpen sport={sport} now={now} />}

        {/* A CONFIDENCE BOARD (contests.meta.scoring, stamped at creation) is its
            own sheet; every board opened before the start keeps the one below. */}
        {view.phase === 'living' && view.contest?.scoring === 'confidence' && (
          <ConfidenceBoard
            view={view}
            signedIn={uid != null}
            signinHref={shellSigninHref(dest, isShell)}
            hasHandle={hasHandle}
            sportSwitch={sportSwitch}
            season={season}
            ats={ats}
          />
        )}
        {view.phase === 'living' && view.contest?.scoring !== 'confidence' && (
          <PickemBoard
            view={view}
            signedIn={uid != null}
            signinHref={shellSigninHref(dest, isShell)}
            hasHandle={hasHandle}
            initialConfirmedAt={view.confirmedAt ?? null}
            locksAt={view.contest.locksAt}
            sportSwitch={sportSwitch}
            season={season}
            ats={ats}
          />
        )}

        {/* AN ALL-VOID CLOSE (ruling sun-11 item 1): no grade card, no field -
            the label. */}
        {view.phase === 'settled' && view.contest?.voidAll && (
          <VoidAllLabel style={{ margin: '12px' }} />
        )}
        {view.phase === 'settled' && !view.contest?.voidAll && (
          <PickemSettled sport={sport} view={view} uid={uid} now={now} league={sp.league ?? null} dest={dest} />
        )}
        </ViewerTzProvider>
      </main>
      <SiteFooter />
    </>
  );
}

/**
 * THE GRADE CARD (relay 2b item 4). The field facts view.receipt already
 * carried (rank, rarest correct pick) stay untouched below the fold as the
 * old receipt's own summary line - the grade card is the new, full
 * per-game verdict treatment, not a replacement for a fact receiptFor()
 * already computes correctly.
 */
async function PickemSettled({ sport, view, uid, now, league, dest }) {
  // ?league=<id> PICKS ONE OF THE READER'S OWN LEAGUES; anything else is the
  // national board (lib/leagues/boardScope.js - the Weekly/Draft rule). The
  // league filters the board's LEADERBOARD, which only the settled grade
  // screen has - a living board has no field table to filter, so it draws no
  // chips (a control that goes nowhere is worse than none).
  const scope = await boardScope(uid, league, { game: 'pickem', sport });
  const chips = leagueChips(dest, scope.leagues, scope.picked);
  const leaderboard = await pickemBoardLeaderboard(view.contest.id, uid, { limit: 5, memberIds: scope.memberIds, leagueRow: scope.picked });
  // NULL WHEN THE NEXT BOARD ALREADY EXISTS (relay 4 item 2). boardPlan now
  // refuses to plan a board that is already in the table, so this line
  // stops advertising an opening for a board a reader could already play -
  // which is what it was doing on PROD, under a settled board's grade card.
  const { plan: nextPlan } = await boardPlan({ leagueSlug: sport, now }).catch(() => ({ plan: null }));
  const next = nextPlan ? { opensAt: nextPlan.opensAt } : null;
  const nextNumber = nextPlan
    ? await plannedBoardNumberFor({ sport, locksAt: nextPlan.locksAt })
    : null;
  return (
    <>
      <PickemGrade
        view={view} sport={sport} settledAtIso={view.contest.settledAt}
        leaderboard={leaderboard} next={next} nextBoardNumber={nextNumber}
        userId={uid} chips={chips} leagueName={scope.picked?.name ?? null}
      />
      {view.receipt?.best && (
        <div className="gg-mathline">
          Rarest correct pick: {view.receipt.best.name} ({view.receipt.best.pct}% of field).
        </div>
      )}
    </>
  );
}

/**
 * THE GHOST DERIVES FROM THE SCHEDULE, NOT A STATIC LINE (relay 2c-fix
 * item 1) - boardPlan() is the exact read-only half of the creation the
 * cron will eventually run, so "Board {n} opens ... first lock ..." can
 * never disagree with what actually gets created. Board number uses the
 * same per-sport formula ensurePickemBoard() applies at creation and
 * lib/games/read.js's own lobby-row ghost already uses: 1 + the count of
 * this sport's pickem contests that opened earlier. Nothing renders at all
 * when boardPlan() itself finds nothing (no upcoming games for this sport
 * whatsoever) - no chip may claim knowledge it doesn't have.
 */
async function PreOpen({ sport, now }) {
  const { plan, reason } = await boardPlan({ leagueSlug: sport, now }).catch(() => ({ plan: null }));
  // A CONFIDENCE NIGHT WITH FEWER THAN THREE GAMES HAS NO BOARD (lib/nba/dayPickem.js
  // NBA_MIN_GAMES) - said in words, not as an empty ghost (wed-6, Derik's copy).
  if (!plan && reason === 'thin-slate') {
    return (
      <section className="pk-ghost">
        <div className="big">{NBA_THIN_NIGHT}</div>
      </section>
    );
  }
  if (!plan) {
    return (
      <section className="pk-ghost">
        <div className="big">{preOpenHeadline(sport, { planned: false })}</div>
      </section>
    );
  }
  const n = await plannedBoardNumberFor({ sport, locksAt: plan.locksAt });
  return (
    <section className="pk-ghost">
      <div className="big">{preOpenHeadline(sport, { planned: true })}</div>
      <div className="when">
        Board {n} opens <StandaloneDateOnly iso={plan.opensAt} /> &middot; first lock <StandaloneDate iso={plan.firstKickoff ?? plan.locksAt} tbd={sport === 'mlb' && isPlaceholderKickoff(plan.firstKickoff ?? plan.locksAt)} />
      </div>
    </section>
  );
}
