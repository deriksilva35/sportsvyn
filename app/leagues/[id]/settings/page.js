/**
 * /leagues/[id]/settings - the OWNER's settings (league types, part 2; locked LeagueSettings mock).
 *
 * OWNER ONLY. A non-owner member, a non-member, a signed-out reader and an id that was never issued
 * are ONE answer: notFound() - the same 404 as the league page (./../not-found.js), so this URL
 * teaches a probe nothing. The type switch (League <-> Crew) is the new control; the name is shown,
 * the invite is the league page's share, and members are managed with the Members tab's own menu.
 * The switch's server action re-checks owner on the row (lib/leagues/scopeSwitch.js).
 */

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { auth } from '@/auth';
import { pageCatch } from '@/lib/games/lobbySection';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { resolveShellMode, simViewport } from '@/lib/shell/shell';
import { requireSignInInShell } from '@/lib/shell/signedOut';
import { leagueForOwnerSettings } from '@/lib/leagues/scopeSwitch';
import { leagueScope } from '@/lib/leagues/scope';
import { gameName, scopeSwitchLabels, SCOPE_HELP } from '@/lib/leagues/leagueType';
import { gamesFromRows } from '@/lib/leagues/settings';
import ScopeSwitch from '@/components/leagues/ScopeSwitch';
import { ShareLinkButton } from '@/components/leagues/LeagueMembersControls';
import '../../../games/games.css';
import '../../leagues.css';
import '../../leaguesV1.css';
import '../../leagueBoard.css';
import '../../leagueHome.css';

export const dynamic = 'force-dynamic';
const ROBOTS = Object.freeze({ index: false, follow: false });   // a league is private either way
export const metadata = { title: 'League settings - Sportsvyn', robots: ROBOTS };

export async function generateViewport() {
  return simViewport(await resolveShellMode());
}

export default async function LeagueSettingsPage({ params }) {
  const { id } = await params;
  const leagueId = Number(id);
  if (!Number.isInteger(leagueId)) notFound();
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const isShell = await resolveShellMode();
  requireSignInInShell({ isShell, userId, dest: `/leagues/${leagueId}/settings` });
  const uid = userId == null ? null : Number(userId);
  const lg = uid == null ? null : await leagueForOwnerSettings(uid, leagueId).catch(pageCatch('/leagues/[id]/settings:read', { service: 'page', route: '/leagues/[id]/settings' }));
  if (!lg) notFound();

  const scope = leagueScope({ scope: lg.scope, gameRows: lg.gameRows });
  // "League · The Run · NFL only": the league's own game(s), by name.
  const names = lg.gameRows.map((g) => gameName(g.game_type, g.sport));
  const own = names.length ? [...new Set(names)].join(' + ') : (gamesFromRows(lg.gameRows).join(' + ') || 'its game');
  return (
    <>
      <GlobalHeaderServer activeNav="leagues" />
      <main data-surface="ink">
        <div className="lv lv-league lh">
          <Link className="lv-crumb" href={`/leagues/${lg.id}`}>&larr; {lg.name}</Link>
          <h1 className="lv-lname">Settings</h1>
          <section className="lv-card" aria-label="Name">
            <span className="lv-field">Name</span>
            <p className="lv-card-name" style={{ margin: 0 }}>{lg.name}</p>
          </section>
          <section className="lv-card" aria-label="Type">
            <ScopeSwitch leagueId={lg.id} scope={scope} labels={scopeSwitchLabels(own)} help={SCOPE_HELP} />
          </section>
          <section className="lv-card" aria-label="Invite">
            <span className="lv-field">Invite</span>
            <div className="lv-card-top">
              <span className="lv-card-name" data-join-code>{lg.join_code}</span>
              <ShareLinkButton name={lg.name} token={lg.invite_token} code={lg.join_code} />
            </div>
          </section>
          <section className="lv-card" aria-label="Members">
            <span className="lv-field">Members &middot; {lg.members.length}</span>
            {lg.members.map((m) => (
              <div className="lh-row" key={m.user_id}>
                <span className="lh-who"><span className="lh-name"><span className="lh-handle">{Number(m.user_id) === uid ? 'You' : m.handle ? `@${m.handle}` : 'A member'}</span></span></span>
                <span className="lv-note">{Number(m.user_id) === uid ? 'Owner' : ''}</span>
              </div>
            ))}
            <Link className="lv-btn lv-btn--quiet" href={`/leagues/${lg.id}?tab=members`}>Manage members</Link>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
