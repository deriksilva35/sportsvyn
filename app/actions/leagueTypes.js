'use server';

/**
 * app/actions/leagueTypes.js - league types, part 2: the owner's League/Crew switch, RUN IT BACK,
 * the member's JOIN / "Not this time", and the crew's NUDGE. Auth + the age gate + revalidate;
 * the rules are lib/leagues/scopeSwitch.js and lib/leagues/leagueInvites.js, which re-check the
 * owner / the member on the rows as they are now.
 */

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';
import { setLeagueScope, setLeagueMaxMembers } from '@/lib/leagues/scopeSwitch';
import { runItBack, answerInvite, nudgeMembers } from '@/lib/leagues/leagueInvites';
import { leagueMemberIds, leagueDetail } from '@/lib/leagues/core';
import { crewGames, crewTab, pickCrewGame } from '@/lib/leagues/crewBoard';

async function uid() {
  const session = await auth();
  const id = session?.user?.id ?? null;
  return id == null ? null : Number(id);
}

const FAIL = (reason) => ({ ok: false, reason });

/** Owner: League <-> Crew. */
export async function setLeagueScopeAction(leagueId, scope) {
  const userId = await uid();
  if (userId == null) return FAIL('Sign in first');
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    const res = await setLeagueScope(userId, Number(leagueId), scope);
    if (res.ok) { revalidatePath(`/leagues/${Number(leagueId)}`); revalidatePath('/leagues'); }
    return res;
  } catch {
    return FAIL('Could not change the type');
  }
}

/** Owner: run this league back into an open game (a NEW league + invites; nobody is added). */
export async function runItBackAction(leagueId, targetKey) {
  const userId = await uid();
  if (userId == null) return FAIL('Sign in first');
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    const res = await runItBack(userId, Number(leagueId), String(targetKey ?? ''));
    if (res.ok) { revalidatePath(`/leagues/${Number(leagueId)}`); revalidatePath('/leagues'); revalidatePath('/games'); }
    return res;
  } catch {
    return FAIL('Could not run it back');
  }
}

/** The invite card's JOIN ('join') or "Not this time" ('decline'). */
export async function answerInviteAction(inviteId, answer) {
  const userId = await uid();
  if (userId == null) return FAIL('Sign in first');
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    const res = await answerInvite(userId, Number(inviteId), answer);
    revalidatePath('/games'); revalidatePath('/leagues');
    return res;
  } catch {
    return FAIL('Could not do that');
  }
}

/** Any crew member: nudge the members with no entry in this game (tab key 'run-cfb'). */
export async function nudgeCrewAction(leagueId, tab) {
  const userId = await uid();
  if (userId == null) return FAIL('Sign in first');
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    const league = await leagueDetail(Number(leagueId), userId);
    if (!league) return FAIL('Only a crew member can nudge');
    const members = league.members.map((m) => ({ userId: Number(m.user_id), handle: m.handle }));
    const games = await crewGames(members.map((m) => m.userId));
    const g = pickCrewGame(games, String(tab ?? ''));
    if (!g || g.tab !== String(tab ?? '')) return FAIL('Could not nudge');
    const t = await crewTab(league, members, { game: g.game, sport: g.sport });
    const missing = new Set(t.missing.map((m) => m.userId));
    const entrantIds = members.map((m) => m.userId).filter((id) => !missing.has(id));
    const res = await nudgeMembers(userId, Number(leagueId), { game: g.game, sport: g.sport, entrantIds, lockAt: g.lockAt });
    if (res.ok) revalidatePath('/games');
    return res;
  } catch {
    return FAIL('Could not nudge');
  }
}

/** Owner: Max members, 2-100, never below the members already in (lib/leagues/scopeSwitch.js). */
export async function setLeagueMaxMembersAction(leagueId, n) {
  const userId = await uid();
  if (userId == null) return FAIL('Sign in first');
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    const res = await setLeagueMaxMembers(userId, leagueId, n);
    if (res.ok) { revalidatePath(`/leagues/${Number(leagueId)}`); revalidatePath(`/leagues/${Number(leagueId)}/settings`); }
    return res;
  } catch (e) {
    console.error('[leagues] max members', e?.message);
    return FAIL('Could not save that');
  }
}
