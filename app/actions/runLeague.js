'use server';

/**
 * app/actions/runLeague.js - the football Run board's two league writes: start a
 * league on this Run, join one by code. Both delegate to the existing league
 * spine (lib/leagues/core.js createRunLeague / joinLeague); this file is auth,
 * the age gate, the football-sport check and the revalidate - no second model.
 */

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { createRunLeague, joinLeague } from '@/lib/leagues/core';
import { fireInviteEmail } from '@/lib/leagues/inviteEmailSend';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';
import { isFootballSport, screenOf } from '@/lib/run/footballScreens';
import { seasonNowFor } from '@/lib/run/sports';
import { currentRunRound } from '@/lib/run/create';

async function uid() {
  const session = await auth();
  const id = session?.user?.id ?? null;
  return id == null ? null : Number(id);
}

/** The season this Run is in: the live round's, else the calendar's. */
async function seasonOf(sport) {
  const now = new Date();
  const c = await currentRunRound({ now, sport }); // a throw lands in the action's own catch
  return c?.season_year ?? seasonNowFor(sport, now);
}

export async function createRunLeagueAction(sport, name, scope = 'league') {
  if (!isFootballSport(sport)) return { ok: false, reason: 'Could not create the league' };
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    const res = await createRunLeague(userId, name, { sport, season: await seasonOf(sport) }, { scope });
    if (res.ok) {
      revalidatePath(`${screenOf(sport).base}/board`);
      await fireInviteEmail(res.leagueId);   // never throws, never blocks the create
    }
    return res;
  } catch {
    return { ok: false, reason: 'Could not create the league' };
  }
}

export async function joinRunLeagueAction(sport, code) {
  if (!isFootballSport(sport)) return { ok: false, reason: 'Could not join' };
  const userId = await uid();
  if (userId == null) return { ok: false, reason: 'Sign in first' };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  try {
    const res = await joinLeague(userId, code);
    if (!res.ok) return res;
    const base = screenOf(sport).base;
    revalidatePath(`${base}/board`);
    // JOIN-FIRST: a join lands on the league's Join step (pick its six), not the board - nothing is entered by joining.
    return { ...res, href: `${base}/join?league=${encodeURIComponent(String(res.leagueId))}` };
  } catch {
    return { ok: false, reason: 'Could not join' };
  }
}
