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
import { leagueScope, settingsSections, memberLabel, RUN_CFP_SETTINGS_LINE } from '@/lib/leagues/scope';
import { bracketAccess } from '@/lib/bracketGame/flag';
import { bracketContest } from '@/lib/bracketGame/contest';
import { leagueRules } from '@/lib/bracketGame/leagueRules';
import { entriesOn } from '@/lib/bracketGame/tables';
import { contestLockLabel } from '@/lib/time/contestLock';
import { cfbSeasonOf } from '@/lib/football/advance';
import LeagueBracketSettings from '@/components/bracketGame/LeagueBracketSettings';
import { gameName, scopeSwitchLabels, SCOPE_HELP } from '@/lib/leagues/leagueType';
import { gamesFromRows } from '@/lib/leagues/settings';
import ScopeSwitch from '@/components/leagues/ScopeSwitch';
import LeagueDangerSheet from '@/components/leagues/LeagueDangerSheet';
import { canDelete } from '@/lib/leagues/leagueDeleteRules';
import { ShareLinkButton } from '@/components/leagues/LeagueMembersControls';
import InviteEmailButtons from '@/components/leagues/InviteEmailButtons';
import MaxMembersSetting from '@/components/leagues/MaxMembersSetting';
import '../../../games/games.css';
import '../../leagues.css';
import '../../leaguesV1.css';
import '../../leagueBoard.css';
import '../../leagueHome.css';
import '../../../bracket/cfp/entries.css';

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
  const sections = settingsSections({ scope: lg.scope, gameRows: lg.gameRows });
  const bracket = !sections.bracket ? null : await bracketSection(lg, uid).catch((e) => { console.error('[leagues/settings] bracket section', e?.message); return null; });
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
          {bracket ? <LeagueBracketSettings leagueId={lg.id} {...bracket} /> : null}
          {sections.runCfp ? (
            <section className="lv-card" aria-label="The Run · CFP" data-run-cfp-settings>
              <span className="lv-field">The Run &middot; CFP</span>
              <p className="lv-note">{RUN_CFP_SETTINGS_LINE}</p>
            </section>
          ) : null}
          <section className="lv-card" aria-label="Invite">
            <span className="lv-field">Invite</span>
            <div className="lv-card-top">
              <span className="lv-card-name" data-join-code>{lg.join_code}</span>
              <ShareLinkButton name={lg.name} token={lg.invite_token} code={lg.join_code} />
            </div>
            <p className="lv-note">The invite email is written to be forwarded: the link, the code and how each game plays.</p>
            <InviteEmailButtons leagueId={lg.id} />
          </section>
          {lg.kind === 'games' ? (
            <section className="lv-card" aria-label="Max members">
              <MaxMembersSetting leagueId={lg.id} value={lg.max_members} members={lg.members.length} />
            </section>
          ) : null}
          <section className="lv-card" aria-label="Members">
            <span className="lv-field">Members &middot; {lg.members.length}</span>
            {lg.members.map((m) => (
              <div className="lh-row" key={m.user_id}>
                {/* lh-row's first column is the standings' 24px rank: an empty cell, so the name gets the wide one. */}
                <span aria-hidden="true" />
                <span className="lh-who"><span className="lh-name"><span className="lh-handle" data-member-name>{memberLabel(m)}</span></span></span>
                <span className="lv-note">{Number(m.user_id) === Number(lg.owner_id) ? 'Owner' : ''}</span>
              </div>
            ))}
            <Link className="lv-btn lv-btn--quiet" href={`/leagues/${lg.id}?tab=members`}>Manage members</Link>
          </section>
          {/* OWNER'S DELETE: a games league only - a fantasy (Fantrax keeper) league shows nothing and the server refuses. */}
          {canDelete({ isOwner: true, kind: lg.kind }) ? (
            <section className="lv-card" aria-label="Delete league">
              <span className="lv-field">Delete league</span>
              <p className="lv-note">Removes the league for everyone. Brackets and picks stay.</p>
              <LeagueDangerSheet mode="delete" leagueId={lg.id} name={lg.name} />
            </section>
          ) : null}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

/**
 * THE BRACKET SECTION: only for a league that plays the bracket itself, or a crew (settingsSections - no
 * Run CFP alias), and only while the bracket is open to this reader. null = no section.
 */
async function bracketSection(lg, uid) {
  const access = bracketAccess({ env: process.env, userId: uid });
  if (!access.view) return null;
  const now = new Date();
  const contest = await bracketContest('cfb', cfbSeasonOf(now));
  if (!contest) return null;
  const ready = await entriesOn();
  return {
    ready, canEdit: access.enter, rules: await leagueRules(lg.id, contest.id, { present: ready }),
    rounds: contest.shape.rounds.map(({ key, short, points }) => ({ key, short, points })),
    locked: now >= new Date(contest.locksAt), lockLabel: contestLockLabel(contest.locksAt),
  };
}
