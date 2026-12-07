'use server';

// app/actions/bracket.js - save-on-submit for The Bracket · CFP. A thin door: auth and the age
// gate here, every rule (flag, lock, picks, tiebreak) in lib/bracketGame/save.js.

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';
import { saveBracketEntry } from '@/lib/bracketGame/save';

/** @param {{ picks: Record<string, number>, tiebreak: { champ: number, opp: number } | null }} input */
export async function saveBracket({ picks, tiebreak } = {}) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return { ok: false, reason: 'signed_out', line: 'Sign in to fill out your bracket.' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  const r = await saveBracketEntry(Number(userId), { picks, tiebreak });
  if (r.ok) revalidatePath('/bracket/cfp');
  return r;
}
