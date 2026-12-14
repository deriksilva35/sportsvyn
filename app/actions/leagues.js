'use server';

/**
 * app/actions/leagues.js - the writes a league needs: create, join (by the
 * typed code or the link token), the owner's invite reset, and the owner's
 * Pick'em format change (S2).
 *
 * All fail soft with a sentence: a league form must never strand somebody
 * mid-group-chat with a stack trace. Validation lives in lib/leagues - these
 * are auth + delegation.
 *
 * JOIN IS BY CODE OR TOKEN ONLY - there is no join-by-league-id action. League
 * ids are serial; a join keyed on one lets anybody walk into every league.
 */

import { auth } from '@/auth';
import { createLeague, joinLeague, setLeaguePickFormat, undoPendingPickFormat } from '@/lib/leagues/core';
import { joinByInvite, resetInvite } from '@/lib/leagues/invite';
import { setMemberRole, removeMember, leaveLeague, setNotifyPrefs } from '@/lib/leagues/members';
import { setBotsOn } from '@/lib/leagues/draftLink';
import { deleteLeague } from '@/lib/leagues/leagueDelete';
import { fireInviteEmail, resendInviteEmail, inviteTextFor } from '@/lib/leagues/inviteEmailSend';
import { revalidatePath } from 'next/cache';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';

async function uid() {
  const session = await auth();
  const id = session?.user?.id ?? null;
  return id == null ? null : Number(id);
}

/**
 * The create sheet (/leagues/new) is the ONLY way a league is made. The board
 * chips' name-only quick-create is gone (Derik, fri-2): a league without its
 * games, span and format is refused here rather than defaulted.
 */
export async function createLeagueAction(formData) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  if (!formData.has('span')) return { ok: false, reason: 'Make a league from the create sheet' };
  const settings = {
        games: formData.getAll('games').flatMap((g) => String(g).split(',')),
        span: formData.get('span'),
        scoring: formData.get('scoring'),
        format: formData.get('format'),
        dropWorst: formData.get('dropWorst'),
        maxMembers: formData.get('maxMembers'),
        lateJoins: formData.get('lateJoins'),
        pickFormat: formData.get('pickFormat'),
      };
  try {
    // SCOPE (league types, part 2): 'league' (default) or 'crew'; createLeague refuses anything else.
    const scope = formData.get('scope');
    const res = await createLeague(userId, formData.get('name'), settings, scope ? { scope: String(scope) } : {});
    // The invite email to the creator, written to be forwarded. Never blocks or fails the create (fireInviteEmail cannot throw).
    if (res?.ok) await fireInviteEmail(res.leagueId);
    return res;
  } catch {
    return { ok: false, reason: 'Could not create the league' };
  }
}

export async function joinLeagueAction(formData) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await joinLeague(userId, formData.get('code'));
  } catch {
    return { ok: false, reason: 'Could not join' };
  }
}

/** /j/<key>'s JOIN tap. The key is the code or the token the link carried. */
export async function joinInviteAction(key) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await joinByInvite(userId, key);
  } catch {
    return { ok: false, reason: 'Could not join' };
  }
}

/** The owner's "Send me the invite email" (3 a day per league). */
export async function resendInviteEmailAction(leagueId) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await resendInviteEmail(userId, Number(leagueId));
  } catch (e) {
    console.error('[league-invite-email] resend action failed', { message: e?.message });
    return { ok: false, reason: 'Could not send the invite email' };
  }
}

/** The owner's "Copy invite text": the same words as the email, as plain text. */
export async function inviteTextAction(leagueId) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await inviteTextFor(userId, Number(leagueId));
  } catch (e) {
    console.error('[league-invite-email] text action failed', { message: e?.message });
    return { ok: false, reason: 'Could not read the invite text' };
  }
}

/** The owner's reset: a new code and a new link; the old ones stop working. */
export async function resetInviteAction(leagueId) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await resetInvite(userId, Number(leagueId));
  } catch {
    return { ok: false, reason: 'Could not reset the invite' };
  }
}

/**
 * The commissioner's Pick'em format: a free change before the first week locks,
 * then a pre-S2 league's one-time switch, else the change is queued for next
 * season (lib/leagues/pickFormat.js).
 */
export async function setLeaguePickFormatAction(leagueId, pickFormat) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await setLeaguePickFormat(userId, Number(leagueId), pickFormat);
  } catch {
    return { ok: false, reason: 'Could not change the format' };
  }
}

/** Undo a queued Pick'em format change (commissioner only). */
export async function undoPendingPickFormatAction(leagueId) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await undoPendingPickFormat(userId, Number(leagueId));
  } catch {
    return { ok: false, reason: 'Could not undo the change' };
  }
}

// ---------------------------------------------------------------------------
// THE MEMBERS TAB (thu-4) - roles, removal, leaving, the reader's toggles.
// The rules are lib/leagues/members.js canAct(); every write re-checks them
// against the rows as they are now.
// ---------------------------------------------------------------------------

/** Owner: make a member co-admin (role 'co_admin') or back ('member'). */
export async function setMemberRoleAction(leagueId, targetId, role) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await setMemberRole(userId, Number(leagueId), Number(targetId), role);
  } catch {
    return { ok: false, reason: 'Could not change the role' };
  }
}

/** Owner, or a co-admin for a plain member: remove them (they stay out). */
export async function removeMemberAction(leagueId, targetId) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  try {
    return await removeMember(userId, Number(leagueId), Number(targetId));
  } catch {
    return { ok: false, reason: 'Could not remove them' };
  }
}

/** Anyone but the owner: leave the league. */
export async function leaveLeagueAction(leagueId) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  try {
    return await leaveLeague(userId, Number(leagueId));
  } catch {
    return { ok: false, reason: 'Could not leave the league' };
  }
}

/** Owner only (games leagues only): delete the league - the server re-checks owner, kind and the typed name. Entries stay. */
export async function deleteLeagueAction(leagueId, typedName) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  try {
    const res = await deleteLeague(userId, Number(leagueId), typedName);
    if (res.ok) { revalidatePath('/leagues'); revalidatePath('/bracket/cfp/board'); revalidatePath('/bracket/cfp'); }
    return res;
  } catch {
    return { ok: false, reason: 'Could not delete the league' };
  }
}

/** The reader's own notification toggles - stored; the senders come later. */
export async function setLeagueNotifyAction(leagueId, prefs) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await setNotifyPrefs(userId, Number(leagueId), prefs ?? {});
  } catch {
    return { ok: false, reason: 'Could not save that' };
  }
}

/** The draft league owner's switch: empty seats are bots, or stay empty (slice 3). */
export async function setLeagueBotsAction(leagueId, on) {
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    return await setBotsOn(userId, Number(leagueId), on === true);
  } catch {
    return { ok: false, reason: 'Could not save that' };
  }
}
