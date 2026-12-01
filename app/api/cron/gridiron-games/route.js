/**
 * /api/cron/gridiron-games — smart-tick games poller. Fires every 5 min; for each
 * of CFB + NFL it runs a games-only sync only when it should:
 *   · live window  -> kind 'live-poll'  (a game is on; 5-min cadence)
 *   · else baseline -> kind 'baseline'  (last ok games run older than
 *                       BASELINE_INTERVAL_MIN)
 *   · else          -> kind 'noop'      (nothing to do; sampled to keep the table
 *                       quiet — recorded only on the top-of-hour tick, so ~1
 *                       noop row per source per hour)
 * Runs under a per-source advisory lock; if held, records 'skipped-locked'.
 * Season is resolved at runtime (2026), so the first runs bootstrap the 2026
 * schedule (idempotent upserts). Every decision lands in sync_runs. A failed run
 * OR unknownStatus > 0 (fail-loud mapStatus miss — e.g. an unverified NFL live
 * token) triggers the throttled alert.
 *
 * Auth: Bearer ${CRON_SECRET} (same secret as the soccer crons).
 */

import { sql } from '@/lib/db';
import { cronAuthorized } from '@/lib/pollers/cronAuth';
import { syncNflGames, syncCfbGames } from '@/lib/gridiron/sync';
import { resolveSeasonYear } from '@/lib/pollers/seasonResolver';
import { liveWindowDetail } from '@/lib/pollers/liveWindow';
import { withAdvisoryLock } from '@/lib/pollers/lock';
import { recordRun, recordDecision, lastGamesRunAt, probeCfbdBudget } from '@/lib/pollers/runRecorder';
import { maybeAlert } from '@/lib/pollers/alerts';
import { relockRunRounds } from '@/lib/run/relock';
import { refusalAlertBody } from '@/lib/gridiron/kickoffGuard';
import { BASELINE_INTERVAL_MIN, LIVE_INTERVAL_MIN, GAMES_WINDOW_HOURS } from '@/lib/pollers/cadence';

export const dynamic = 'force-dynamic';
// 120, not 60: a Saturday run was measured at 87.7 s. The window below is the
// fix; this is the headroom while a big CFB slate still sits inside it.
export const maxDuration = 120;

// EVERY KIND HERE IS WINDOWED - live-poll and baseline both ingest only games
// kicking off within GAMES_WINDOW_HOURS of now. The whole season is
// /api/cron/gridiron-season's, once a day at 09:00Z.
const tickWindow = () => ({ now: new Date(), hours: GAMES_WINDOW_HOURS });

const LEAGUES = [
  { slug: 'nfl', source: 'nfl-games', cfbd: false,
    run: (leagueId, season, kind) => syncNflGames(leagueId, season, { broadcasts: kind === 'baseline', window: tickWindow() }) },
  // CFB BROADCASTS ARE NOT ON THIS CRON AT ALL (sun-9 f). Who is carrying a
  // game is set days ahead; the 30-min baseline re-asked it with two CFBD
  // /games/media calls, ~96 a day for a fact that changes weekly.
  // gridiron-season reads media once a day at 09:00Z (broadcasts: true there),
  // which is the whole of the CFB outlet's cadence now. The NFL arm above is
  // ESPN, not CFBD quota, and keeps its baseline read.
  //
  // timings.nfl: the NFL league's wall time on THIS tick, carried into the CFB
  // row (sun-9 a) - they share one 120 s function, so a slow NFL is a slow CFB.
  { slug: 'cfb', source: 'cfb-games', cfbd: true,
    run: (leagueId, season, kind, ctx) => syncCfbGames(leagueId, season, { broadcasts: false, window: tickWindow(), timings: { nfl: ctx.elapsed['nfl-games'] ?? 0 } }) },
];

async function leagueIdBySlug(slug) {
  const r = await sql`SELECT id FROM leagues WHERE slug = ${slug} LIMIT 1`;
  return r[0]?.id ?? null;
}

export async function GET(request) {
  if (!cronAuthorized(request)) return new Response('Unauthorized', { status: 401 });

  const now = new Date();
  const season = resolveSeasonYear(now);
  // Sample noop rows: only the first tick of each hour records one.
  const recordNoop = now.getUTCMinutes() < LIVE_INTERVAL_MIN;
  const decisions = [];
  const elapsed = {};   // source -> ms this tick spent on it

  for (const lg of LEAGUES) {
    const leagueStart = Date.now();
    const leagueId = await leagueIdBySlug(lg.slug);
    if (leagueId == null) { decisions.push({ source: lg.source, decision: 'no-league-row' }); continue; }

    // liveWindowDetail rather than isLiveWindow so the TBD-placeholder count
    // reaches the decision record. From late September most of a CFB Saturday
    // carries a midnight-ET placeholder; without this the rule would do its
    // work invisibly and a quiet poller would look identical to a broken one.
    const { live, considered, tbdExcluded } = await liveWindowDetail(sql, leagueId, now, {
      log: (msg, ctx) => console.log(`[gridiron-games] ${msg}`, JSON.stringify(ctx)),
    });
    let kind;
    if (live) {
      kind = 'live-poll';
    } else {
      const last = await lastGamesRunAt(sql, lg.source);
      const elapsedMin = last ? (now.getTime() - new Date(last).getTime()) / 60000 : Infinity;
      kind = elapsedMin >= BASELINE_INTERVAL_MIN ? 'baseline' : 'noop';
    }

    // tbd_excluded rides on the recorded decision too, not just the console
    // line: a console log is gone in a fortnight and the question this answers
    // ("was the poller quiet because nothing was on, or because we excluded 42
    // placeholders?") gets asked weeks later against sync_runs.
    const windowCtx = { considered, tbd_excluded: tbdExcluded };
    if (kind === 'noop') {
      if (recordNoop) await recordDecision(sql, { source: lg.source, kind: 'noop', summary: { season, ...windowCtx } });
      decisions.push({ source: lg.source, decision: 'noop', season, ...windowCtx });
      continue;
    }

    const outcome = await withAdvisoryLock(lg.source, async () => {
      const res = await recordRun(sql, {
        source: lg.source,
        kind,
        budget: lg.cfbd ? probeCfbdBudget : null,
        run: () => lg.run(leagueId, season, kind, { elapsed }),
      });
      const unknown = res.summary?.unknownStatus ?? 0;
      // KICKOFF DRIFT IS ITS OWN ALARM, not a line inside the generic one. A
      // refusal means we are deliberately serving a value the provider
      // disagrees with, which someone has to see the same day - and the alert
      // has to NAME the games, because releasing a genuine reschedule means
      // knowing which row to touch.
      const refused = res.summary?.kickoffRefused ?? [];
      if (refused.length) {
        await maybeAlert(sql, {
          source: `${lg.source}-kickoff`,
          subject: `[pollers] ${lg.source} REFUSED ${refused.length} kickoff revision(s) as ET/UTC drift`,
          body: refusalAlertBody({ source: lg.source, refusals: refused }),
          // The kept/refused/delta per game rides the ALERT row too, not just
          // the email. A forensic read weeks later opens the alert first; it
          // should not have to find the sync run that triggered it to learn
          // which games were held.
          detail: refused,
        });
        console.warn(`[gridiron-games] kickoff drift refused`, JSON.stringify(refused));
      }
      if (!res.ok || unknown > 0) {
        await maybeAlert(sql, {
          source: lg.source,
          subject: `[pollers] ${lg.source} ${!res.ok ? 'FAILED' : `unknownStatus=${unknown}`}`,
          body: `source: ${lg.source}\nkind: ${kind}\nseason: ${season}\n\n${res.error ?? JSON.stringify(res.summary)}`,
        });
      }
      return res;
    });

    elapsed[lg.source] = Date.now() - leagueStart;
    if (outcome.locked) {
      await recordDecision(sql, { source: lg.source, kind: 'skipped-locked', summary: { season, ...windowCtx } });
      decisions.push({ source: lg.source, decision: 'skipped-locked', ...windowCtx });
    } else {
      decisions.push({ source: lg.source, decision: kind, ok: outcome.result.ok, id: outcome.result.id, ...windowCtx });
    }
  }

  // THE RUN'S ROUND LOCKS FOLLOW THE KICKOFFS JUST WRITTEN (lib/run/relock.js). CrewOS schedules the
  // cfp-status runs off contests.locks_at, and board-state reads it too. Only after a CFB sync that ran;
  // a failure is logged and reported in the response, and never fails the games sync above.
  // The NFL playoffs' Run rounds follow the NFL sync the same way (run-nfl-1): same function,
  // sport 'nfl', after an 'nfl-games' sync that ran.
  for (const [sport, source] of [['cfb', 'cfb-games'], ['nfl', 'nfl-games']]) {
    if (!decisions.some((d) => d.source === source && d.ok)) continue;
    try {
      const relocked = await relockRunRounds({ sport, now: new Date() });
      if (relocked.length) console.log('[run-relock]', sport, JSON.stringify(relocked));
      decisions.push({ source: `${sport}-run-relock`, ok: true, relocked });
    } catch (e) {
      console.error('[run-relock] failed', sport, e);
      decisions.push({ source: `${sport}-run-relock`, ok: false, error: String(e?.message ?? e) });
    }
  }
  return Response.json({ season, decisions });
}
