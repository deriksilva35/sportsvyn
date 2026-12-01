'use server';

// app/actions/runCfp.js - save-on-change for the football six (the CFP and,
// from run-nfl-1, the NFL playoffs). The same thin door as app/actions/run.js
// (auth, the age gate, then lib/run/entry owns every rule), with ONE MORE LOCK:
// the sport's own flag (RUN_CFP / RUN_NFL), read off the contest the pick names.
// While it is off only the admin account, or a house persona on a preview round,
// gets past cfpEntryAllowed - the flag closes the door, not only the Games row.

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { saveRunPick, clearRunPick } from '@/lib/run/entry';
import { cfpEntryAllowed } from '@/lib/run/cfp';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';
import { reasonLine } from '@/lib/run/cfpView';
import { screenOf } from '@/lib/run/footballScreens';

/** A refusal carries its own sentence, so the button prints the server's words. */
const said = (r, sport = undefined) => (r?.ok ? r : { ...r, line: reasonLine(r, sport ? { sport } : {}) });

export async function saveCfpPickAction(contestId, slot, player) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return said({ ok: false, reason: 'signed_out' });
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  const gate = await cfpEntryAllowed(userId, contestId);
  if (!gate.ok) return said(gate, gate.sport);
  const r = await saveRunPick(Number(userId), Number(contestId), String(slot), {
    playerId: String(player?.playerId), teamId: Number(player?.teamId),
    kind: String(player?.kind ?? player?.position ?? ''), position: player?.position ?? null,
    name: player?.name ?? null, team: player?.team ?? null,
  });
  // The roster the button sends the reader back to must render the NEW pick, not a cached one.
  // PER SPORT: the CFP's roster is /run/cfp, the NFL's /run/nfl.
  if (r?.ok) revalidatePath(screenOf(gate.sport).base);
  return said(r, gate.sport);
}

export async function clearCfpPickAction(contestId, slot) {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (userId == null) return said({ ok: false, reason: 'signed_out' });
  const ageRefused = await ageGateRefusal(userId); if (ageRefused) return ageRefused;
  const gate = await cfpEntryAllowed(userId, contestId);
  if (!gate.ok) return said(gate, gate.sport);
  const r = await clearRunPick(Number(userId), Number(contestId), String(slot));
  if (r?.ok) revalidatePath(screenOf(gate.sport).base);
  return said(r, gate.sport);
}
