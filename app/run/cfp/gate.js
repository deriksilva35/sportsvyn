// app/run/cfp/gate.js - the read every /run/cfp page opens with: who is
// reading, the CFP round, and whether they may see it. FAIL CLOSED: with
// RUN_CFP off a reader who is not the admin (or a house persona on a preview
// round) gets the 404 - the same answer a route that does not exist gives.

import { notFound } from 'next/navigation';
import { auth } from '@/auth';
import { cfpContext } from '@/lib/run/cfp';
import { resolveShellMode } from '@/lib/shell/shell';
import { shellSigninHref } from '@/lib/shell/signinHref';
import { isPracticeRound } from '@/lib/run/practice';
import { CONTEST_PAGE_TZ } from '@/lib/time/contestLock';

// THE SAME GATE SERVES /run/nfl (run-nfl-1): `sport` picks the round and the flag
// (RUN_CFP / RUN_NFL); the answer for a closed door is the same 404.
export async function cfpGate(path = '/run/cfp', { sport = 'cfb' } = {}) {
  const session = await auth();
  const uid = session?.user?.id ?? null;
  const ctx = await cfpContext(uid, { now: new Date(), sport });
  if (!ctx.access.view) notFound();
  const shell = await resolveShellMode().catch(() => null);
  return {
    ...ctx,
    uid: uid == null ? null : Number(uid),
    // THE PAGE'S ZONE IS PT for every reader (lib/time/contestLock.js CONTEST_PAGE_TZ): kickoffs read "5:00 PM PT".
    tz: CONTEST_PAGE_TZ,
    preview: ctx.contest?.meta?.preview === true,
    practice: isPracticeRound(ctx.contest),
    signinHref: shellSigninHref(path, shell?.isShell ?? false),
  };
}
