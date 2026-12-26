'use server';

// app/actions/runCfp.js - save-on-change for the football six (the CFP and,
// from run-nfl-1, the NFL playoffs). The same thin door as app/actions/run.js
// (auth, the age gate, then lib/run/entry owns every rule), with ONE MORE LOCK:
// the sport's own flag (RUN_CFP / RUN_NFL), read off the contest the pick names.
// While it is off only the admin account, or a house persona on a preview round,
// gets past cfpEntryAllowed - the flag closes the door, not only the Games row.
//
// JOIN-FIRST (migration 162): every write names its CONTEST - leagueId null is the Sportsvyn contest, a league id
// is that league's six. A pick in the Sportsvyn contest needs the reader to be IN it (the "Yes" or an earlier six):
// nothing ever lands in the Sportsvyn contest by itself. The contest moves (enter, the switch, Manage contests) are
// lib/run/leagueSixes.js; this file is only the door.

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { saveRunPick, clearRunPick } from '@/lib/run/entry';
import { submitSix } from '@/lib/run/submitSixDb';
import { cfpEntryAllowed, clubRefusalContext } from '@/lib/run/cfp';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';
import { reasonLine } from '@/lib/run/cfpView';
import { screenOf } from '@/lib/run/footballScreens';
import { joinFirstOn, inSportsvyn, enterSportsvyn, enterLeague, setLinked, leaveLeagueRound } from '@/lib/run/leagueSixes';
import { sql } from '@/lib/db';

/** A refusal carries its own sentence, so the button prints the server's words. */
const said = (r, sport = undefined, ctx = {}) => (r?.ok ? r : { ...r, line: reasonLine(r, { ...(sport ? { sport } : {}), ...ctx }) });
const leagueOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

/** Signed in, past the age gate, let in on this contest's sport. -> { userId, gate } | { refused } */
async function door(contestId) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return { refused: said({ ok: false, reason: 'signed_out' }) };
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return { refused: ageRefused };
  const gate = await cfpEntryAllowed(userId, contestId);
  if (!gate.ok) return { refused: said(gate, gate.sport) };
  return { userId: Number(userId), gate };
}

/** The Sportsvyn six takes a pick only from a reader who is in the Sportsvyn contest (join-first). */
async function sportsvynRefusal(userId, contestId, sport) {
  if (!(await joinFirstOn(sport))) return null;
  const [c] = await sql`SELECT id, sport, season_year, meta FROM contests WHERE id = ${Number(contestId)} AND game_type = 'run'`;
  return (await inSportsvyn(userId, c)) ? null : 'not_in_sportsvyn';
}

export async function saveCfpPickAction(contestId, slot, player, leagueId = null) {
  const d = await door(contestId); if (d.refused) return d.refused;
  const { userId, gate } = d;
  const lg = leagueOf(leagueId);
  if (lg == null) { const no = await sportsvynRefusal(userId, contestId, gate.sport); if (no) return said({ ok: false, reason: no }, gate.sport); }
  const r = await saveRunPick(userId, Number(contestId), String(slot), {
    playerId: String(player?.playerId), teamId: Number(player?.teamId),
    kind: String(player?.kind ?? player?.position ?? ''), position: player?.position ?? null,
    name: player?.name ?? null, team: player?.team ?? null,
  }, { leagueId: lg });
  // The roster the button sends the reader back to must render the NEW pick, not a cached one.
  // PER SPORT: the CFP's roster is /run/cfp, the NFL's /run/nfl.
  if (r?.ok) revalidatePath(screenOf(gate.sport).base);
  // THE CFP NAMES THE CLUB in a bye / out refusal (the codes are unchanged).
  const ctx = r?.ok ? {} : await clubRefusalContext(Number(contestId), player?.teamId, r?.reason);
  return said(r, gate.sport, ctx);
}

export async function clearCfpPickAction(contestId, slot, leagueId = null) {
  const d = await door(contestId); if (d.refused) return d.refused;
  const { userId, gate } = d;
  const r = await clearRunPick(userId, Number(contestId), String(slot), { leagueId: leagueOf(leagueId) });
  if (r?.ok) revalidatePath(screenOf(gate.sport).base);
  return said(r, gate.sport);
}

/**
 * "SUBMIT SIX": a receipt on a full six (lib/run/submitSix.js), never a gate - not submitting changes nothing.
 * The reader is the session's; there is no user argument to point at another reader's six.
 */
export async function submitSixAction(contestId, leagueId = null) {
  const d = await door(contestId); if (d.refused) return d.refused;
  const r = await submitSix(d.userId, Number(contestId), { leagueId: leagueOf(leagueId) });
  if (r?.ok) revalidatePath(screenOf(d.gate.sport).base);
  return said(r, d.gate.sport);
}

/**
 * THE JOIN STEP (a league: "Same six as my Sportsvyn contest" - the default - or "Pick a different six") and the
 * Sportsvyn ENTER (leagueId null). A league entry also counts in the Sportsvyn contest (lib/run/leagueSixes.js).
 */
export async function enterRunContestAction(contestId, { leagueId = null, linked = true } = {}) {
  const d = await door(contestId); if (d.refused) return d.refused;
  const { userId, gate } = d;
  const lg = leagueOf(leagueId);
  const r = lg == null
    ? await enterSportsvyn(userId, Number(contestId))
    : await enterLeague(userId, Number(contestId), lg, { linked: linked !== false });
  if (r?.ok) revalidatePath(screenOf(gate.sport).base);
  return said(r, gate.sport);
}

/** "Same six as my Sportsvyn contest": ON points the league at the Sportsvyn six; OFF copies it and diverges. */
export async function setRunLinkAction(contestId, leagueId, linked) {
  const d = await door(contestId); if (d.refused) return d.refused;
  const r = await setLinked(d.userId, Number(contestId), leagueOf(leagueId), linked === true);
  if (r?.ok) revalidatePath(screenOf(d.gate.sport).base);
  return said(r, d.gate.sport);
}

/**
 * MANAGE CONTESTS and the first-six crew sheet: `on` / `off` are league ids. ON = linked (the Sportsvyn six; the reader
 * gets an empty one when they have none); OFF takes the league out of this
 * round (refused once one of its picks has kicked off). Stops at the first refusal and says it.
 */
export async function changeRunContestsAction(contestId, { on = [], off = [] } = {}) {
  const d = await door(contestId); if (d.refused) return d.refused;
  const { userId, gate } = d;
  for (const id of (on ?? []).map(leagueOf).filter((x) => x != null)) {
    const r = await enterLeague(userId, Number(contestId), id, { linked: true });
    if (!r?.ok) return said(r, gate.sport);
  }
  for (const id of (off ?? []).map(leagueOf).filter((x) => x != null)) {
    const r = await leaveLeagueRound(userId, Number(contestId), id);
    if (!r?.ok) return said(r, gate.sport);
  }
  revalidatePath(screenOf(gate.sport).base);
  return { ok: true };
}
