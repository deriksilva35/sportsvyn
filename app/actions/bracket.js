'use server';

// app/actions/bracket.js - the server actions of The Bracket · CFP. Thin doors: auth and the age gate here,
// every rule (flag, lock, picks, names, caps, owner and member checks) in lib/bracketGame/*.

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';
import { saveBracketEntry } from '@/lib/bracketGame/save';
import { createBracket as create, renameBracket as rename, deleteBracket as remove, setPrimaryBracket as primary } from '@/lib/bracketGame/entries';
import { setLeagueRules, setLeagueEntries } from '@/lib/bracketGame/leagueRules';

const SIGNED_OUT = { ok: false, reason: 'signed_out', line: 'Sign in to fill out your bracket.' };

async function who() {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return { refusal: SIGNED_OUT };
  const ageRefused = await ageGateRefusal(userId);
  if (ageRefused) return { refusal: ageRefused };
  return { uid: Number(userId) };
}

const refresh = (r) => { if (r?.ok) revalidatePath('/bracket/cfp'); return r; };

/** @param {{ picks: Record<string, number>, tiebreak: { champ: number, opp: number } | null, entryId?: number | null }} input */
export async function saveBracket({ picks, tiebreak, entryId = null } = {}) {
  const w = await who(); if (w.refusal) return w.refusal;
  return refresh(await saveBracketEntry(w.uid, { picks, tiebreak, entryId }));
}

/** @param {{ name: string }} input */
export async function createBracket({ name } = {}) {
  const w = await who(); if (w.refusal) return w.refusal;
  return refresh(await create(w.uid, name));
}

/** @param {{ entryId: number, name: string }} input */
export async function renameBracket({ entryId, name } = {}) {
  const w = await who(); if (w.refusal) return w.refusal;
  return refresh(await rename(w.uid, entryId, name));
}

/** @param {{ entryId: number }} input */
export async function deleteBracket({ entryId } = {}) {
  const w = await who(); if (w.refusal) return w.refusal;
  return refresh(await remove(w.uid, entryId));
}

/** @param {{ entryId: number }} input */
export async function setPrimaryBracket({ entryId } = {}) {
  const w = await who(); if (w.refusal) return w.refusal;
  return refresh(await primary(w.uid, entryId));
}

/** Owner only (re-checked on the row). @param {{ leagueId: number, rules: object }} input */
export async function saveLeagueBracketRules({ leagueId, rules } = {}) {
  const w = await who(); if (w.refusal) return w.refusal;
  const r = await setLeagueRules(w.uid, leagueId, rules);
  if (r.ok) { revalidatePath(`/leagues/${Number(leagueId)}/settings`); revalidatePath('/bracket/cfp/board'); }
  return r;
}

/** Members only. @param {{ leagueId: number, entryIds: number[] }} input */
export async function saveLeagueBracketEntries({ leagueId, entryIds } = {}) {
  const w = await who(); if (w.refusal) return w.refusal;
  const r = await setLeagueEntries(w.uid, leagueId, entryIds);
  if (r.ok) revalidatePath('/bracket/cfp/board');
  return r;
}
