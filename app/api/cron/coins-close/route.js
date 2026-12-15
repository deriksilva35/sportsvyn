/**
 * /api/cron/coins-close - THE TUESDAY DRAWING (Rules v0.1 s2, s5; coins-2 B5).
 *
 * 0 16 * * 2 and 0 17 * * 2 UTC (?slot=pdt / ?slot=pst): 09:00 PT in either
 * half of the year. Vercel's clock is UTC, so the route does not trust it: a
 * week closes only once its own closes_at (09:00 PT, lib/coins/week.js) has
 * passed, and drawn_at is claimed once - the other firing finds nothing.
 * Off unless COINS=on AND COINS_DRAW=on (launch mode: no-op, logged). Shares the 'coins' lock with the hourly mint.
 * lib/coins/close.js runClose: mint, auto-drop, seed, draw, winners, next
 * week, push + email to every entrant.
 *
 * Auth: Bearer ${CRON_SECRET}.
 */

import { sql } from '@/lib/db';
import { cronAuthorized } from '@/lib/pollers/cronAuth';
import { withAdvisoryLock } from '@/lib/pollers/lock';
import { recordRun, recordDecision } from '@/lib/pollers/runRecorder';
import { maybeAlert } from '@/lib/pollers/alerts';
import { coinsEnabled, coinsDrawEnabled } from '@/lib/coins/mint';
import { runClose, openCurrentWeek } from '@/lib/coins/close';
import { makeResultsSender } from '@/lib/coins/resultsEmail';
import { notifyPersonalized } from '@/lib/push/notify';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const SOURCE = 'coins-close';

/** Open the current week; a failure is alerted, never thrown - the drawing's own result still stands. */
async function openWeek() {
  try {
    return await openCurrentWeek();
  } catch (e) {
    console.error('[coins-close] week open failed', e?.message);
    await maybeAlert(sql, { source: SOURCE, subject: '[coins-close] the new coin week did not open', body: String(e?.message ?? e) });
    return null;
  }
}

export async function GET(request) {
  if (!cronAuthorized(request)) return new Response('Unauthorized', { status: 401 });
  if (!coinsEnabled()) {
    await recordDecision(sql, { source: SOURCE, kind: 'skipped-off', summary: {} });
    return Response.json({ decision: 'skipped-off' });
  }
  if (!coinsDrawEnabled()) {
    // LAUNCH MODE: the meter runs, the drawing does not. No week closes, nothing is auto-dropped or drawn.
    // The week still opens here, at 09:00 PT - not at the next hourly mint (15 Dec).
    const week = await openWeek();
    console.log(`[coins-close] COINS_DRAW is not on: launch mode, the drawing is off - no-op; week open: ${week?.id ?? 'FAILED'}`);
    await recordDecision(sql, { source: SOURCE, kind: 'skipped-draw-off', summary: { week: week?.id ?? null } });
    return Response.json({ decision: 'skipped-draw-off', week: week?.id ?? null });
  }
  const outcome = await withAdvisoryLock('coins', async () => recordRun(sql, {
    source: SOURCE, kind: 'run',
    run: async () => runClose({ send: makeResultsSender(), notify: notifyPersonalized }),
  }));
  if (outcome.locked) {
    await recordDecision(sql, { source: SOURCE, kind: 'skipped-locked', summary: {} });
    return Response.json({ decision: 'skipped-locked' });
  }
  // Whatever the drawing did (drawn, nothing to close, failed), the current week is open after this run.
  await openWeek();
  const res = outcome.result;
  const s = res.summary ?? {};
  if (!res.ok) await maybeAlert(sql, { source: SOURCE, subject: '[coins-close] the drawing failed', body: String(res.error ?? '') });
  else if (s.decision === 'drawn') await maybeAlert(sql, { source: SOURCE, subject: `[coins-close] week ${s.ordinal} drawn`, body: JSON.stringify(s, null, 2) });
  return Response.json({ ok: res.ok, ...s });
}
