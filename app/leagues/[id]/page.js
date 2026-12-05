/**
 * /leagues/[id] - the league page (Leagues V1, canvas board League).
 *
 * MEMBERS get the league home (components/leagues/LeagueBoard.js, thu-4): the
 * date + LIVE eyebrow and INVITE, the three tiles, the STANDINGS | TODAY |
 * CHAT | MEMBERS rail (lib/leagues/nav - the scoresNav law, so a link can open
 * a tab, a period chip or a crew game) and "Latest in the league". Every number is DERIVED by
 * lib/leagues/table.js from each game's own settled results - The Daily from
 * its live v2 runs (daily_board_runs), never the dead v1 puzzle_entries the
 * pre-V1 Daily tab read. ?invite=1 opens the share sheet (the create sheet
 * lands here with it up).
 *
 * NON-MEMBERS GET A 404, AND NOTHING ELSE (ruling sun-12 item 8). Signed out,
 * signed in but not a member, or an id that was never issued: all three call
 * notFound(), and ./not-found.js renders the sign-in prompt or "This league is
 * private" - the same body and the same status for "not yours" and "does not
 * exist", because the id in this URL is serial and a probe must not learn which
 * ids are leagues. Not the name, not the member count, not the games: nothing
 * is read for a non-member at all. generateMetadata follows the same rule. The
 * invite link (/j/<key>) still shows the name - holding it is the invitation.
 *
 * No ad-hoc entry SQL on this page (pinned by test): the readers are the
 * league modules'.
 */

import { pageCatch } from '@/lib/games/lobbySection';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { auth } from '@/auth';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { resolveShellMode, simViewport } from '@/lib/shell/shell';
import { requireSignInInShell } from '@/lib/shell/signedOut';
import { leagueDetail } from '@/lib/leagues/core';
import { parseLeagueTab, parseLeagueView, leagueHref, leagueTabs, landingTab } from '@/lib/leagues/nav';
import { loadDraftHome } from '@/lib/leagues/draftLink';
import { leagueTable } from '@/lib/leagues/table';
import { latestEvents } from '@/lib/leagues/events';
import LeagueBoard from '@/components/leagues/LeagueBoard';
import CrewPage from '@/components/leagues/CrewPage';
import RunItBackCard from '@/components/leagues/RunItBackCard';
import LeagueInviteCards from '@/components/leagues/LeagueInviteCards';
import { leagueScope } from '@/lib/leagues/scope';
import { crewGames, crewTab, pickCrewGame } from '@/lib/leagues/crewBoard';
import { invitesFor, runBackOffer } from '@/lib/leagues/leagueInvites';
import { gameName, gameShort, lockLabel } from '@/lib/leagues/leagueType';
import { readViewerTz } from '@/lib/gridiron/serverTz';
import '../../games/games.css';
import '../leagues.css';
import '../leaguesV1.css';
import '../leagueBoard.css';
import '../leagueHome.css';
import '../leagueDraft.css';
import '../pickFormat.css';

export const dynamic = 'force-dynamic';

export async function generateViewport() {
  return simViewport(await resolveShellMode());
}

// THE TITLE IS A MEMBER'S. A non-member's tab, unfurl and search snippet read
// the generic title - the name only ever comes from the member-scoped reader.
// Never indexed: a league is private either way.
const LEAGUE_ROBOTS = Object.freeze({ index: false, follow: false });
const GENERIC_TITLE = 'Leagues - Sportsvyn';

export async function generateMetadata({ params }) {
  const { id } = await params;
  const leagueId = Number(id);
  const session = await auth().catch(() => null);
  const uid = session?.user?.id == null ? null : Number(session.user.id);
  const lg = uid == null || !Number.isInteger(leagueId)
    ? null
    : await leagueDetail(leagueId, uid).catch(pageCatch('/leagues/[id]:leagueDetail', { service: 'page', route: '/leagues/[id]' }));
  return { title: lg ? `${lg.name} - Leagues - Sportsvyn` : GENERIC_TITLE, robots: LEAGUE_ROBOTS };
}

export default async function LeaguePage({ params, searchParams }) {
  const { id } = await params;
  const leagueId = Number(id);
  if (!Number.isInteger(leagueId)) notFound();
  const sp = (await searchParams) ?? {};
  const asked = parseLeagueTab(sp);

  const session = await auth();
  const userId = session?.user?.id ?? null;
  const isShell = await resolveShellMode();
  const dest = leagueHref(leagueId, asked);
  requireSignInInShell({ isShell, userId, dest });

  const uid = userId == null ? null : Number(userId);
  const league = uid == null ? null : await leagueDetail(leagueId, uid).catch(pageCatch('/leagues/[id]:leagueDetail', { service: 'page', route: '/leagues/[id]' }));

  // ---- NON-MEMBER, SIGNED OUT, OR NO SUCH LEAGUE: one 404 ---------------
  // Nothing about the league is read on this path - ./not-found.js is the body.
  if (!league) notFound();

  // THE RAIL (slice 3): a league holding a Fantrax draft shows DRAFT, and opens
  // on it when it plays no other games.
  const rail = leagueTabs({ hasDraft: league.draft_config_id != null, hasGames: (league.games?.length ?? 0) > 0 });
  const tab = landingTab(asked, rail);

  const isOwner = league.owner_id != null && Number(league.owner_id) === uid;
  const scope = leagueScope(league);

  // ---- A CREW (league types, part 2): the crew page - the game switcher, one game's entrants ranked. ----
  // An explicit ?tab= (Standings, Members, Chat...) is the league's own page, so every existing link
  // still lands where it did; the crew page is the crew's front door.
  if (scope === 'crew' && league.kind === 'games' && sp.tab == null) {
    const members = league.members.map((m) => ({ userId: Number(m.user_id), handle: m.handle }));
    const games = await crewGames(members.map((m) => m.userId)).catch(pageCatch('/leagues/[id]:crewGames', { service: 'page', route: '/leagues/[id]' })) ?? [];
    const wanted = typeof sp.game === 'string' && /^[a-z0-9_-]{1,40}$/.test(sp.game) ? sp.game : null;
    const current = pickCrewGame(games, wanted);
    const tab = current ? await crewTab(league, members, current).catch(pageCatch('/leagues/[id]:crewTab', { service: 'page', route: '/leagues/[id]' })) : null;
    return (
      <>
        <GlobalHeaderServer activeNav="leagues" />
        <main data-surface="ink">
          <div className="lv" style={{ paddingBottom: 0 }}>
            <Link className="lv-crumb" href="/leagues">&larr; Leagues</Link>
          </div>
          <CrewPage league={league} uid={uid} isOwner={isOwner} games={games} current={current} tab={tab} />
        </main>
        <SiteFooter />
      </>
    );
  }

  // ---- MEMBER: the board ----------------------------------------------------
  const view = parseLeagueView(sp);
  const table = await leagueTable(league, view).catch(pageCatch('/leagues/[id]:leagueTable', { service: 'page', route: '/leagues/[id]' }));
  // "Latest in the league" (lib/leagues/events.js): the three newest lines.
  const events = table ? await latestEvents(league.id, { limit: 3, unit: table.unit }).catch(() => []) : [];
  const draft = league.draft_config_id != null ? await loadDraftHome(league.draft_config_id, uid).catch(() => null) : null;
  // RUN IT BACK (owner) and the run-back invites of THIS league (members): both read tables that may not
  // exist before migration 158 - they answer "nothing" then, never an error.
  const offer = isOwner ? await runBackOffer(uid, league, { scope }).catch(pageCatch('/leagues/[id]:runBackOffer', { service: 'page', route: '/leagues/[id]' })) : null;
  // Lock times in the reader's zone - the zone the Play header names (sv_tz).
  const tz = await readViewerTz();
  const cards = await invitesFor(uid, { oldLeagueId: league.id, tz }).catch(pageCatch('/leagues/[id]:invitesFor', { service: 'page', route: '/leagues/[id]' }, []));
  const top3 = offer?.final ? (table?.standings?.rows ?? []).slice(0, 3).map((r) => ({
    rank: r.place, name: r.userId === uid ? 'You' : r.handle ? `@${r.handle}` : 'A member', total: Number(r.total ?? 0).toFixed(1),
  })) : [];
  return (
    <>
      <GlobalHeaderServer activeNav="leagues" />
      <main data-surface="ink">
        <div className="lv" style={{ paddingBottom: 0 }}>
          <Link className="lv-crumb" href="/leagues">&larr; Leagues</Link>
        </div>
        {isOwner ? (
          <div className="lv" style={{ paddingBottom: 0 }}>
            <Link className="lv-crumb" href={`/leagues/${league.id}/settings`}>Settings</Link>
          </div>
        ) : null}
        <div className="lv" style={{ paddingBottom: 0 }}>
          <LeagueInviteCards cards={cards} />
          {offer ? (
            <RunItBackCard
              leagueId={league.id} leagueName={league.name} targetKey={offer.target.key} targetName={offer.target.name}
              targetShort={gameShort(offer.target.game, offer.target.sport)} targetVersion={offer.target.version}
              lockLabel={lockLabel(offer.target.lockAt, tz)} others={offer.others} memberCount={offer.memberCount}
              gameName={offer.fromGame ? gameName(offer.fromGame.game_type, offer.fromGame.sport) : league.name}
              final={offer.final} rows={top3} champion={top3[0]?.name && top3[0].name !== 'You' ? top3[0].name : top3[0]?.name ?? null} />
          ) : null}
        </div>
        {table ? (
          <LeagueBoard league={league} table={table} uid={uid} tab={tab} rail={rail} draft={draft} openInvite={sp.invite === '1'} events={events} />
        ) : (
          <div className="lv"><p className="lv-empty">The table could not load. Pull to refresh.</p></div>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
