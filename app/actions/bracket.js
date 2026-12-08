'use server';

// app/actions/bracket.js - the server actions of The Bracket · CFP. Thin doors: auth and the age gate here,
// every rule (flag, lock, picks, names, caps, owner and member checks) in lib/bracketGame/*.

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';
import { saveBracketEntry } from '@/lib/bracketGame/save';
import { createBracket as create, renameBracket as rename, deleteBracket as remove, setPrimaryBracket as primary } from '@/lib/bracketGame/entries';
import { setLeagueRules } from '@/lib/bracketGame/leagueRules';
import { setLeagueEntries, enterContest, changePlacements } from '@/lib/bracketGame/placements';

const SIGNED_OUT = { ok: false, reason: 'signed_out', line: 'Sign in to fill out your bracket.' };

const refresh = (r) => { if (r?.ok) revalidatePath('/bracket/cfp'); return r; };

/** @param {{ picks: Record<string, number>, tiebreak: { champ: number, opp: number } | null, entryId?: number | null }} input */
export async function saveBracket({ picks, tiebreak, entryId = null } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  return refresh(await saveBracketEntry(Number(userId), { picks, tiebreak, entryId }));
}

/** @param {{ name: string }} input */
export async function createBracket({ name } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  return refresh(await create(Number(userId), name));
}

/** @param {{ entryId: number, name: string }} input */
export async function renameBracket({ entryId, name } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  return refresh(await rename(Number(userId), entryId, name));
}

/** @param {{ entryId: number }} input */
export async function deleteBracket({ entryId } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  return refresh(await remove(Number(userId), entryId));
}

/** @param {{ entryId: number }} input */
export async function setPrimaryBracket({ entryId } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  return refresh(await primary(Number(userId), entryId));
}

/** Owner only (re-checked on the row). @param {{ leagueId: number, rules: object }} input */
export async function saveLeagueBracketRules({ leagueId, rules } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  const r = await setLeagueRules(Number(userId), leagueId, rules);
  if (r.ok) { revalidatePath(`/leagues/${Number(leagueId)}/settings`); revalidatePath('/bracket/cfp/board'); }
  return r;
}

/** Members only. @param {{ leagueId: number, entryIds: number[] }} input */
export async function saveLeagueBracketEntries({ leagueId, entryIds } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  const r = await setLeagueEntries(Number(userId), leagueId, entryIds);
  if (r.ok) revalidatePath('/bracket/cfp/board');
  return r;
}

/**
 * JOIN A CONTEST (join-first): put a bracket - one of yours, or a new one named `name` - in a league's contest
 * (leagueId) or the Sportsvyn contest (leagueId null). alsoSportsvyn: Join3's "Yes, add it", only when tapped.
 * @param {{ leagueId?: number | null, entryId?: number | null, name?: string | null, alsoSportsvyn?: boolean }} input
 */
export async function enterBracketContest({ leagueId = null, entryId = null, name = null, alsoSportsvyn = false } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  const r = await enterContest(Number(userId), { leagueId, entryId, name, alsoSportsvyn: alsoSportsvyn === true });
  if (r.ok) { revalidatePath('/bracket/cfp'); revalidatePath('/bracket/cfp/board'); }
  return r;
}

/** Add / remove one bracket's contests ('sv' = the Sportsvyn contest, else league ids). @param {{ entryId: number, add?: (string|number)[], remove?: (string|number)[] }} input */
export async function changeBracketContests({ entryId, add = [], remove = [] } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return SIGNED_OUT;
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  const r = await changePlacements(Number(userId), entryId, { add, remove });
  if (r.ok) { revalidatePath('/bracket/cfp'); revalidatePath('/bracket/cfp/board'); }
  return r;
}
