// services/live-poller/index.mjs — the droplet's live loop. ONE PROCESS, ONE
// LOOP PER LEAGUE, and as thin as it can be: every decision it makes was made
// in a pure module under lib/live/ and tested without a network or a clock.
//
// WHY IT IS NOT A CRON. Vercel's minimum cron granularity is a minute, and a
// minute is not fast enough for a score. This is a long-lived process on a box
// that is already always on, holding an advisory lock so the Vercel tick knows
// to stand back.
//
// WHAT IT WRITES: status, both scores, metadata.live_state,
// metadata.detail.final_seen_at. What it never touches: drives, plays,
// line_scores, broadcasts, kickoff_at, teams, week. Those have their own
// writers on their own cadences.

import { neon } from '@neondatabase/serverless';
import { cadence, sleepUntilNext, kickoffDelta, afterPoll } from '../../lib/live/cadence.js';
import { addCalls, callsToday, applyCap, overCap, DEFAULT_CAP } from '../../lib/live/quota.js';
import { shouldPoll, createCapNotes } from '../../lib/live/capPolicy.js';
import { StatsTracker, nbaPlaysDue } from '../../lib/live/statsCadence.js';
import { syncGameStats } from '../../lib/gridiron/gameStatsSync.js';
import { syncMlbGameStats } from '../../lib/mlb/statsSync.js';
import { syncMlbPlays } from '../../lib/mlb/playsSync.js';
import { syncNbaGameStats, syncNbaLastPlay } from '../../lib/nba/statsSync.js';
import { createNflPlays, liveNflGames, playsWrittenAt } from '../../lib/live/nflPlays.js';
import { importPlaysFor } from '../../lib/gridiron/playsImport.js';
import { snapshotLiveBoards } from '../../lib/boards/live.js';
import { snapshotMlbBoards } from '../../lib/boards/mlb.js';
import { kickIfDayDone } from '../../lib/mlb/advanceKick.js';
import { kickIfStageDone } from '../../lib/football/advanceKick.js';
import { kickNflIfStageDone } from '../../lib/football/nflAdvance.js';
import { createKickThrottle, newFinals } from '../../lib/cfb/finalKick.js';
import { cfbFinalWeeks, runKickedImport } from '../../lib/cfb/finalKickRun.js';
import { refreshMlbProbables, REFRESH_MS as PROBABLES_MS } from '../../lib/mlb/probablesRefresh.js';
import { LIVE_LOCK } from '../../lib/live/handshake.js';
import { withBdlErrors } from '../../lib/bdl/http.js';
import { reportBdlErrors } from '../../lib/pollers/bdlFailure.js';
import { checkWatchdogAlive, CHECK_EVERY_MS as WATCHDOG_CHECK_MS } from '../../lib/ops/watchdogWatch.js';
import { parseProviderError } from '../../lib/pollers/providerError.js';
import { withAdvisoryLock, directConnectionString, lockKey } from '../../lib/pollers/lock.js';
import { resolveBdlGameId } from '../../lib/cfb/bdlLive.js';
import { pollOnce, sweepLostFinals, cfbdScoreboard, cfbScoreboardWithFallback, bdlAsCfbdScoreboard, bdlDay, mlbDay, fromCfbd, fromBdl, fromMlb, mlbDetail, mlbEnrich, mlbKickoff, nbaDay, fromNba, nbaDetail, nbaKickoff, writeNbaDetail } from './poll.mjs';
import { sportOf } from '../../lib/live/vocabulary.js';
import { dispatch } from '../../lib/push/dispatch.js';
import { drainPushCounts } from '../../lib/push/warn.js';
import { execSync } from 'node:child_process';
import * as neonmod from '@neondatabase/serverless';
import { bootCheckGate } from '../../lib/ops/bootCheck.mjs';
import { installAppErrorHooks, recordWithin } from '../../lib/ops/appErrors.js';

// Uncaught errors -> app_errors, then exit 1 exactly as node would (lib/ops/appErrors.js).
installAppErrorHooks('live-poller');

const { Client } = neonmod;
const DB = process.env.PROD_DATABASE_URL;
if (!DB) { console.error('PROD_DATABASE_URL missing'); process.exit(1); }
const sql = neon(DB);

const HEARTBEAT_MS = 5 * 60 * 1000;

const ALERT_AFTER_FAILURES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
// THE CFB BOX-SCORE KICK (sun-6 item 2, lib/cfb/finalKick.js). One throttle for
// the process: at most one CFBD week import per ten minutes, a trailing run for
// finals inside the window, and the hourly cron as the backstop. The run is
// fired off the poll loop's await chain and never throws into it.
// After `log`: a const used in a top-level initializer must already exist (TDZ) -
// placed above it, the poller died at import on 5 Oct (06:50Z) and restart-looped.
const cfbKick = createKickThrottle({ run: (batch) => runKickedImport(batch, { sql, log }), log });
const cfbKicked = new Set();

// THE RUNNING COMMIT, RESOLVED ONCE AT STARTUP (defect 4). Node caches
// modules at import, so a process started before a deploy runs the OLD code
// with no way to tell from the outside - which is exactly how 89b168e sat on
// disk unused for 22 hours while the poller kept sending bare-word prefixes.
// Read from git rather than an env var so it cannot be set and then lie.
const HEAD = (() => {
  try { return execSync('git rev-parse --short HEAD', { cwd: process.cwd() }).toString().trim(); }
  catch { return 'unknown'; }
})();

// Map(BDL ncaaf game id -> CFBD game id) for CFB games near now, from our own
// cached ids (external_ids.bdl_ncaaf_game_id). A game about to kick or live
// with no cached id is resolved here by name against the BDL rows this poll
// already fetched (lib/cfb/bdlLive.js resolveBdlGameId; no extra call) and
// cached, so BDL-primary does not wait for the box-score cron to bridge it.
const cfbBridge = async (bdlRows = []) => {
  const rows = await sql`
    SELECT m.id, m.kickoff_at, m.status, m.external_ids, h.name AS home_name, a.name AS away_name
      FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = 'cfb'
      LEFT JOIN teams h ON h.id = m.home_team_id
      LEFT JOIN teams a ON a.id = m.away_team_id
     WHERE m.external_ids ? 'cfbd_game_id'
       AND m.kickoff_at > now() - interval '2 days' AND m.kickoff_at < now() + interval '1 day'`;
  const map = new Map();
  const soon = Date.now() + 30 * 60_000;
  for (const m of rows) {
    let bdl = m.external_ids?.bdl_ncaaf_game_id ?? null;
    const near = m.status === 'live' || (m.status === 'scheduled' && new Date(m.kickoff_at).getTime() <= soon);
    if (bdl == null && near && bdlRows.length) {
      try {
        const r = await resolveBdlGameId(m, {
          fetchGames: async () => bdlRows,
          saveGameId: async (id, gid) => { await sql`
            UPDATE matches SET external_ids = COALESCE(external_ids, '{}'::jsonb)
                   || jsonb_build_object('bdl_ncaaf_game_id', ${String(gid)}::text)
             WHERE id = ${id}`; },
        });
        if (r.id != null) { bdl = r.id; log(`[cfb] bridged match=${m.id} bdl=${r.id}`); }
      } catch (e) { log(`[cfb] bridge failed match=${m.id}: ${e.message}`); }
    }
    if (bdl != null) map.set(String(bdl), m.external_ids.cfbd_game_id);
  }
  return map;
};

const LEAGUES = [
  // BDL FIRST, CFBD WHEN IT FAILS (sat-1: CFBD /scoreboard went 401 on 24 Oct;
  // Derik's BDL plan covers CFB). The bridge is our own cached BDL id per game.
  { slug: 'cfb', providerKey: 'cfbd_game_id', normalise: fromCfbd,
    fetcher: (now, hooks) => cfbScoreboardWithFallback({
      onPrimaryError: hooks?.onPrimaryError,
      primary: bdlAsCfbdScoreboard({ bridge: cfbBridge }),
      fallback: () => cfbdScoreboard()(),
      log,
    })(now) },
  { slug: 'nfl', providerKey: 'bdl_game_id', normalise: fromBdl,
    fetcher: (now) => bdlDay(new Date(now).toISOString().slice(0, 10))() },
  // MLB. SAME CADENCE AS THE NFL - one slate call per poll - but its live
  // state needs a SECOND call per live game: /games carries the inning and
  // nothing else, and the outs and the count are only on /plays, whose param
  // is singular. `enrich` is how a league says so; the two football leagues
  // pass none and the loop is unchanged for them.
  //
  // TWO DAYS, NOT ONE. A 01:45Z first pitch belongs to the previous calendar
  // day in every American sense and to today in UTC; asking for both is one
  // extra call against a 600/minute key and is the difference between seeing
  // a west-coast game and not.
  { slug: 'mlb', providerKey: 'bdl_game_id', normalise: fromMlb,
    fetcher: async (now) => {
      const day = (offset) => new Date(new Date(now).getTime() + offset * 86_400_000)
        .toISOString().slice(0, 10);
      const [a, b] = await Promise.all([mlbDay(day(0))(), mlbDay(day(-1))()]);
      const seen = new Set();
      const rows = [...a.rows, ...b.rows].filter((r) => {
        const k = String(r?.id);
        if (seen.has(k)) return false;
        seen.add(k); return true;
      });
      return { rows, calls: a.calls + b.calls };
    },
    // ONE PROVIDER. BDL's plate appearances carry the half, the outs, the
    // runners, the count and who is at the plate (lib/mlb/bdlLive.js); its
    // /lineups carries the starters and the posted batting orders. The
    // statsapi feed this used to read is not called (25 Sep cutover).
    enrich: mlbEnrich,
    // AND IT RUNS BEFORE FIRST PITCH, for MLB alone. The posted batting order
    // is the bats October and The Run offer; it goes up two or three hours
    // before the game and is changed again on a scratch, so an enrichment that
    // only ran on live rows would see it for the first time when it was already
    // too late to pick against. lineupDue() holds the call rate down.
    enrichScheduled: true,
    // AND THE CANDIDATE WINDOW REACHES AS FAR AHEAD AS lineupDue DOES. Four
    // hours, because that is when batting orders start going up; with the
    // default thirty minutes the pre-kick pass could never see a game in time
    // to be worth picking against. Football keeps the default.
    futureMinutes: 240,
    // AND THE LOOP STAYS AWAKE THAT LONG, SLOWLY. The candidate window reaching
    // four hours ahead buys nothing while the loop is IDLE - pollOnce does not
    // run at all then - and the default pre-kick window is ten minutes, so a
    // batting order posted at 1pm for a 4pm game was still unseen at 3:50.
    // Four hours at five-minute polls, against ten minutes at thirty seconds
    // for the football leagues, which are untouched.
    cadenceOpts: { preKickMin: 240, preKickSec: 300 },
    // THE LINE SCORE AND THE SCORING SUMMARY, which writeLive is forbidden and
    // which are on the row we already hold. Football's equivalents arrive from
    // a different provider on a different cadence and have their own jobs;
    // baseball's do not exist anywhere else, so the poller writes them through
    // lib/mlb/detail.js - a separate statement over separate keys. Without
    // this the game page has no line score and the card no last scoring play,
    // on every game, forever.
    detail: mlbDetail,
    // AND THE FIRST PITCH IS THE PROVIDER'S. A game moved on the day is
    // corrected on the next poll rather than on the next schedule re-sync.
    kickoffOf: mlbKickoff },
  // THE NBA (nba-core, Phase A). One /games call for today and yesterday per
  // poll, plus one /box_scores/live while anything is on - every live game in
  // one call (poll.mjs nbaDay). No enrichment hook: the game row already carries the
  // period, the clock, the line score, the timeouts and the bonus.
  //
  // detail + writeDetail: the line score, timeouts and bonus nest under
  // metadata.detail beside final_seen_at, so the NBA's writer merges one level
  // down (lib/nba/detail.js) instead of MLB's top-level one.
  //
  // kickoffOf: THE TIP IS THE FEED'S, corrected on the poll that sees it move.
  // The 20 Oct opener is filed at a placeholder time; a lock reads kickoff_at
  // and this, with the hourly nba-schedule re-sync, is what keeps it true.
  //
  // LIVE ACTIVITIES STAY OFF for basketball (liveActivitySupported, thu-18).
  { slug: 'nba', providerKey: 'bdl_game_id', normalise: fromNba,
    fetcher: (now) => nbaDay(now)(),
    detail: nbaDetail, writeDetail: writeNbaDetail,
    kickoffOf: nbaKickoff },
];

async function slate(league, now) {
  return sql`
    SELECT m.status, m.kickoff_at AS "kickoffAt",
           (m.metadata->'detail'->>'final_seen_at') AS "finalSeenAt"
      FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = ${league}
     WHERE m.kickoff_at BETWEEN ${now.toISOString()}::timestamptz - interval '8 hours'
                            AND ${now.toISOString()}::timestamptz + interval '18 hours'`;
}

/** One ledger row per POLL WINDOW, not per poll. */
async function openWindow(league, state) {
  const r = await sql`
    INSERT INTO sync_runs (source, kind, started_at, ok)
    VALUES (${`live-poller-${league}`}, ${`window:${state}`}, now(), false) RETURNING id`;
  return r[0].id;
}
async function closeWindow(id, summary, ok = true) {
  await sql`UPDATE sync_runs SET finished_at = now(), ok = ${ok},
            summary = ${JSON.stringify(summary)}::jsonb WHERE id = ${id}`;
}

/**
 * THE HEARTBEAT EXISTS SO A DEAD LOOP IS VISIBLE. An unledgered poller is
 * unauditable: with only window rows, a process that died on a Tuesday and a
 * process correctly idle on a Tuesday write exactly the same thing, which is
 * nothing. Five minutes, always, in every state.
 */
async function heartbeat(league, state, extra) {
  await sql`
    INSERT INTO sync_runs (source, kind, started_at, finished_at, ok, summary)
    VALUES (${`live-poller-${league}`}, 'heartbeat', now(), now(), true,
            ${JSON.stringify({
              state, pid: process.pid, head: HEAD,
              // payloadNull / audienceEmpty ride every heartbeat (defect 3),
              // so a window that dropped pushes says so in the ledger rather
              // than looking identical to a quiet one.
              ...drainPushCounts(),
              ...extra,
            })}::jsonb)`;
}

/**
 * THE LOCK IS HELD FOR THE WHOLE LIVE WINDOW, not per poll. Taking and dropping
 * it every thirty seconds would leave a gap on every cycle that the Vercel tick
 * could land in, which is the collision the lock exists to prevent. So a live
 * window opens one session, keeps it, and closes it when the window does.
 */
async function acquire(league) {
  const client = new Client(directConnectionString(DB));
  await client.connect();
  const got = (await client.query('SELECT pg_try_advisory_lock($1) AS ok', [lockKey(LIVE_LOCK(league))])).rows[0].ok;
  if (!got) { await client.end(); return null; }
  return client;
}
async function release(client, league) {
  if (!client) return;
  try { await client.query('SELECT pg_advisory_unlock($1)', [lockKey(LIVE_LOCK(league))]); }
  finally { await client.end(); }
}

async function loop(lg) {
  let lock = null, windowId = null, failures = 0, pending = 0, lastBeat = 0, lastProbables = 0;
  // The latest provider failure for this league (latest wins; a clean poll clears it). It rides
  // the heartbeat and the window row as summary.provider_error (lib/pollers/providerError.js).
  let providerError = null;
  const window = { polls: 0, scoreChanges: 0, finals: 0, events: 0, calls: 0, unmapped: [], latencies: [], statsCalls: 0, lineups: 0, probables: 0, plays: 0, nflPlays: 0, nflPlaysFailed: 0, bdlErrors: 0, pollFailures: 0 };
  // BOX SCORE PULLS: every 10th live poll per live game, once at final.
  // MLB JOINS ON THE SAME TRACKER. Its ingest existed and was called by
  // nothing, so mlb_player_game_stats stayed empty on every game ever played -
  // which would have settled every October card and every Run roster to zero,
  // healthily. One shared cadence, two sports, one quota count.
  // THE NBA JOINS TOO (nba-core): nba_player_game_stats is what Tonight's Six
  // will settle against, and an ingest nothing calls is the October lesson.
  // NFL PLAY-BY-PLAY, EVERY TICK (drive-2, lib/live/nflPlays.js): started here, never awaited
  // by the score poll, failures counted and logged. Null for every other league.
  const nflPlays = lg.slug === 'nfl'
    ? createNflPlays({ importFn: (id) => importPlaysFor(id), listFn: () => liveNflGames(sql), lastFn: (ids) => playsWrittenAt(sql, ids), log })
    : null;
  const stats = (lg.slug === 'nfl' || lg.slug === 'mlb' || lg.slug === 'nba') ? new StatsTracker() : null;
  let statsCallsToday = 0;

  // THE LEAGUE'S CADENCE KNOBS, read once: the slate's decision and afterPoll use the same ones.
  const copts = lg.cadenceOpts ?? {};
  const capNotes = createCapNotes(log);
  for (;;) {
    const now = new Date();
    let decision;
    try {
      decision = cadence(await slate(lg.slug, now), now, copts);
    } catch (e) {
      log(`[${lg.slug}] slate read failed:`, e.message);
      await sleep(30000); continue;
    }

    const spent = await callsToday(sql, lg.slug, now).catch(() => 0);
    decision = applyCap(decision, spent + pending, lg.slug);
    const active = decision.state !== 'idle' && !decision.state.startsWith('idle');
    capNotes.tick({ league: lg.slug, capped: decision.capped === true, calls: spent + pending, cap: DEFAULT_CAP[lg.slug], windowOpen: false, now });

    // --- lock + window lifecycle -----------------------------------------
    if (active && !lock) {
      lock = await acquire(lg.slug);
      if (!lock) log(`[${lg.slug}] another holder has the live lock; polling anyway is not safe - waiting`);
      else { windowId = await openWindow(lg.slug, decision.state); log(`[${lg.slug}] window open (${decision.state}) ${kickoffDelta(decision.nextKickoffAt, now)}`); }
    }
    if (!active && lock) {
      // A WINDOW THAT SAW A SECONDARY-FEED 4xx/5xx CLOSES FAILED (ruling sun-6).
      // A POLL THAT FAILED OUTRIGHT CLOSES THE WINDOW FAILED TOO (sat-1: ok=true all day on a 401).
      await closeWindow(windowId, { ...window, closedState: decision.state, ...(providerError ? { provider_error: providerError } : {}) }, window.bdlErrors === 0 && window.pollFailures === 0);
      await release(lock, lg.slug); lock = null; windowId = null;
      Object.assign(window, { polls: 0, scoreChanges: 0, finals: 0, events: 0, calls: 0, unmapped: [], latencies: [], statsCalls: 0, lineups: 0, probables: 0, plays: 0, nflPlays: 0, nflPlaysFailed: 0, bdlErrors: 0, pollFailures: 0 });
      capNotes.windowClosed();
      log(`[${lg.slug}] window closed (${decision.state}) ${kickoffDelta(decision.nextKickoffAt, now)}`);
    }
    // CAPPED = SLOW, NOT STOPPED: the window announces it once; the poll below still runs.
    if (lock) capNotes.tick({ league: lg.slug, capped: decision.capped === true, calls: spent + pending, cap: DEFAULT_CAP[lg.slug], windowOpen: true, now });

    // --- the poll ---------------------------------------------------------
    // SCOPED FOR THE SECONDARY FEED (ruling sun-6). Every step below keeps its
    // own try - a failed box score never costs the poll, the plays or the
    // probables - but those catches only logged, so a 401 on every call sat in
    // the journal while the ledger said nothing. withBdlErrors collects every
    // 4xx/5xx the tick saw, however it was caught, and the tick is then written
    // as a FAILED row and alerted under this poller's own source
    // (lib/pollers/bdlFailure.js). Reporting never throws into the loop.
    const { bdlErrors } = await withBdlErrors(async () => {
      if (shouldPoll({ active, lock })) {
        try {
          // The primary feed's failure, whether or not a fallback then answered (CFB: CFBD -> BDL).
          let primaryErr = null;
          const r = await pollOnce(sql, {
            league: lg.slug, providerKey: lg.providerKey,
            fetcher: () => lg.fetcher(now, { onPrimaryError: (e) => { primaryErr = parseProviderError(e?.message); } }), normalise: lg.normalise,
            enrich: lg.enrich ?? null, enrichScheduled: lg.enrichScheduled === true,
            // THE REGISTRY'S detail AND kickoffOf REACH pollOnce. detail was
            // declared on MLB's entry from 22 Sep and never passed here, so the
            // line score and scoring summary filled only when somebody re-ran
            // the schedule import by hand: 0 of 17 finals on 24-25 Sep had a
            // grid. cronWiring-style source test: services/live-poller/mlbBdl.test.mjs.
            detail: lg.detail ?? null, kickoffOf: lg.kickoffOf ?? null,
            ...(lg.writeDetail ? { writeDetail: lg.writeDetail } : {}),
            futureMinutes: lg.futureMinutes ?? 30, now, log,
          });
          // THE LOST-FINAL SWEEP rides the same tick and the same window
          // (defect 2). Cheap - one indexed read that is empty on almost
          // every poll - and contained, so a failure here never costs the
          // poll that just succeeded.
          try {
            const sw = await sweepLostFinals(sql, { league: lg.slug, now, dispatchFn: dispatch, log });
            if (sw.stamped) log(`[${lg.slug}] lost finals swept: ${sw.stamped} (emitted ${sw.emitted})`);
          } catch (e) {
            log(`[${lg.slug}] lost-final sweep failed:`, String(e?.message ?? e).slice(0, 120));
          }
          failures = 0;
          providerError = primaryErr;
          // THE POLL THAT FLIPPED A GAME LIVE WAS A PRE-KICK POLL; the sleep after it is not.
          decision = afterPoll(decision, { wentLive: r.wentLive ?? 0 }, copts);
          pending += r.calls;
          window.polls += 1; window.calls += r.calls;
          window.scoreChanges += r.scoreChanges; window.finals += r.finals;
          // LINEUP WRITES RIDE THE LEDGER. A window that posted no batting order
          // and a window whose pre-kick pass silently stopped running look the
          // same from outside without a count.
          window.lineups += r.lineups ?? 0;
          window.probables += r.probables ?? 0;
          window.events += r.events;
          window.latencies.push(...r.latencies);
          for (const u of r.unmapped) if (!window.unmapped.includes(u)) window.unmapped.push(u);
          if (r.scoreChanges) log(`[${lg.slug}] ${r.scoreChanges} score change(s), ${r.events} event(s)`);
          // THE WIN-PROB LOG, IN THE JOURNAL: rows written and ticks skipped as the
          // same moment (lib/winprob/live.js sameMoment). Silent when both are 0.
          if (r.winprob || r.dup_skipped) log(`[${lg.slug}] winprob wrote=${r.winprob ?? 0} dup_skipped=${r.dup_skipped ?? 0}`);
          // THE LIVE ACTIVITY RIDER, IN THE JOURNAL. Without a line here the
          // rider is invisible: a night where every card froze and a night where
          // nobody had one open read exactly the same. Only polls that found an
          // Activity log at all (poll.mjs drops the empty ones).
          for (const la of r.liveActivities ?? []) {
            // PER ACTIVITY, PER HOUR, ON THE SAME LINE. Without it the only way
            // to answer "how many pushes has this card taken" was to grep the
            // journal and trust its retention; the cadence this relay sets is
            // judged on exactly that number, so it is stated rather than counted
            // afterwards. Shortened ids: the line is read at a glance, and the
            // first eight are enough to tell two cards on one match apart.
            const per = Object.entries(la.perHour ?? {})
              .map(([id, n]) => `${id.slice(0, 8)}=${n}`).join(' ');
            log(`[${lg.slug}] live activity ${la.event} match=${la.matchId} of=${la.activities} sent=${la.sent} failed=${la.failed} revoked=${la.revoked} skipped=${la.skipped}${per ? ` hr[${per}]` : ''}`);
          }
          if (r.unmapped.length) log(`[${lg.slug}] UNMAPPED STATUS:`, r.unmapped.join(', '));
          // THE POSTSEASON ADVANCE, TRIGGER (a) (tue-2, lib/mlb/advanceKick.js): when
          // this poll ended an ET day's last MLB game, the import that opens the next
          // round runs five minutes later. Contained: a failure here is logged and the
          // 10:00Z timer runs the same job.
          if (lg.slug === 'mlb' && r.finalIds?.length) {
            try { await kickIfDayDone(sql, r.finalIds, { log }); } catch (e) { log('[mlb] postseason advance check failed:', String(e?.message ?? e).slice(0, 120)); }
          }
          // THE CFP ADVANCE, TRIGGER (a) (run-cfp-1, lib/football/advanceKick.js): when
          // this poll ended a CFP stage's LAST game, the import that stages the bracket
          // and opens the next Run round runs five minutes later. Contained: a failure
          // is logged and the daily timer runs the same job.
          if (lg.slug === 'cfb' && r.finalIds?.length) {
            try { await kickIfStageDone(sql, r.finalIds, { log }); } catch (e) { log('[cfb] CFP advance check failed:', String(e?.message ?? e).slice(0, 120)); }
          }
          // THE NFL PLAYOFF ADVANCE, TRIGGER (a) (run-nfl-1, lib/football/nflAdvance.js): the
          // CFP's twin - when this poll ended an NFL playoff stage's LAST game, the import that
          // stages the bracket and opens the next Run round runs five minutes later. Contained.
          if (lg.slug === 'nfl' && r.finalIds?.length) {
            try { await kickNflIfStageDone(sql, r.finalIds, { log }); } catch (e) { log('[nfl] playoff advance check failed:', String(e?.message ?? e).slice(0, 120)); }
          }
          // THE CFB BOX SCORE, KICKED BY THE FINAL (sun-6 item 2, lib/cfb/finalKick.js):
          // the CFBD week import for each game this poll turned final, throttled to one
          // run per ten minutes. enqueue() returns at once - the import runs off this
          // await chain - and the hourly cron still catches anything this misses.
          if (lg.slug === 'cfb' && r.finalIds?.length) {
            const ids = newFinals(r.finalIds, cfbKicked);
            try {
              if (ids.length) cfbKick.enqueue(await cfbFinalWeeks(sql, ids));
            } catch (e) {
              // Unmarked, so a later flip of the same game may still kick it.
              for (const id of ids) cfbKicked.delete(id);
              log('[cfb] box-score kick failed:', String(e?.message ?? e).slice(0, 120));
            }
          }
          // NFL PLAYS: start what is due (never awaited), and book what finished since the
          // last tick. A failed import closes the window FAILED, like any secondary-feed error.
          if (nflPlays) {
            await nflPlays.tick(now);
            const d = nflPlays.drain();
            pending += d.calls; window.calls += d.calls; window.nflPlays += d.imported;
            if (d.failed) {
              window.nflPlaysFailed += d.failed; window.bdlErrors += d.failed;
              if (windowId != null) {
                await sql`UPDATE sync_runs SET ok = false, summary = ${JSON.stringify({ ...window })}::jsonb WHERE id = ${windowId}`.catch(() => {});
              }
            }
          }
          if (stats) {
            // the games this window is watching: live now, or seen live earlier
            // (so a flip to final is caught once). One row read, no provider call.
            const seenIds = [...stats.seen.keys()];
            const watched = await sql`
              SELECT m.id, m.status FROM matches m JOIN leagues l ON l.id = m.league_id
               WHERE l.slug = ${lg.slug} AND (m.status = 'live' OR m.id = ANY(${seenIds}::int[]))`;
            const syncBox = lg.slug === 'mlb' ? syncMlbGameStats : lg.slug === 'nba' ? syncNbaGameStats : syncGameStats;
            let boardsDue = false;
            const dueList = stats.due({ polls: window.polls, matches: watched });
            for (const d of dueList) {
              try {
                const g = await syncBox(d.id);
                if (g.changed > 0 || d.why === 'final') boardsDue = true;
                pending += g.calls; window.calls += g.calls; window.statsCalls += g.calls; statsCallsToday += g.calls;
                log(`[${lg.slug}] box score ${d.why} match=${g.matchId} rows=${g.rows} changed=${g.changed} calls=${g.calls}`);
                // THE PITCHES RIDE THE SAME CADENCE AS THE BOX, and the same
                // decision: whatever stats.due() says is due gets both. A second
                // tracker would be a second answer to "how often is often
                // enough", and the two reads are about the same game at the same
                // moment - a box score whose plays are a poll behind is a page
                // that disagrees with itself.
                //
                // ITS FAILURE IS ITS OWN. The box score is what October and The
                // Run settle against; the pitch list is a tab. Losing the tab
                // must never cost the scoring.
                if (lg.slug === 'mlb') {
                  try {
                    const pl = await syncMlbPlays(d.id);
                    pending += pl.calls; window.calls += pl.calls; window.statsCalls += pl.calls; statsCallsToday += pl.calls;
                    window.plays += pl.changed ?? 0;
                    log(`[mlb] plays ${d.why} match=${pl.matchId} rows=${pl.rows} changed=${pl.changed} calls=${pl.calls}`);
                  } catch (e) {
                    log(`[mlb] plays ${d.why} match=${d.id} failed:`, String(e?.message ?? e).slice(0, 120));
                  }
                }
              } catch (e) {
                log(`[${lg.slug}] box score ${d.why} match=${d.id} failed:`, String(e?.message ?? e).slice(0, 120));
              }
            }
            // THE NBA'S PLAYS: EVERY POLL WHILE LIVE - the explicit exception to
            // the one-cadence rule above (Derik, thu-40; the reason and the cost
            // are written at lib/live/statsCadence.js nbaPlaysDue). One /plays
            // call per live game per poll, into `plays` (the game page's list)
            // and metadata.detail.last_play (the card's line), and once more at
            // the final. The box score keeps the due() cadence. Contained: a
            // failed plays read never costs the box or the poll.
            if (lg.slug === 'nba') {
              for (const d of nbaPlaysDue({ matches: watched, due: dueList })) {
                try {
                  const lp = await syncNbaLastPlay(d.id);
                  pending += lp.calls; window.calls += lp.calls; window.statsCalls += lp.calls; statsCallsToday += lp.calls;
                  window.plays += lp.changed ?? 0;
                  if (lp.playsError) log(`[nba] plays ${d.why} match=${d.id} write failed:`, String(lp.playsError).slice(0, 120));
                } catch (e) {
                  log(`[nba] plays ${d.why} match=${d.id} failed:`, String(e?.message ?? e).slice(0, 120));
                }
              }
            }
            // THE LIVE BOARDS' MEMORY (lib/boards/live.js). A box score that moved
            // a stat line moves Weekly and Draft totals; the snapshot is where each
            // entry stood NOW, so the board can say where it stood ten minutes ago.
            // Once per poll, after every box score, and only for the NFL - the two
            // games it serves score from nfl_player_game_stats. ITS FAILURE IS ITS
            // OWN: a missed snapshot costs a movement arrow, never the scoring.
            if (boardsDue && lg.slug === 'nfl') {
              try {
                const b = await snapshotLiveBoards({ sport: 'nfl', now: new Date() });
                if (b.written) log(`[nfl] live boards snapshot contests=${b.contests} rows=${b.written}`);
              } catch (e) {
                log('[nfl] live boards snapshot failed:', String(e?.message ?? e).slice(0, 120));
              }
            }
            // AND OCTOBER'S AND THE RUN'S (lib/boards/mlb.js): the same once-per-poll
            // write after an MLB box score, holding each tournament's standing on the
            // contest in play. Contained the same way.
            if (boardsDue && lg.slug === 'mlb') {
              try {
                const b = await snapshotMlbBoards({ now: new Date() });
                if (b.written) log(`[mlb] live boards snapshot boards=${b.boards} rows=${b.written}`);
              } catch (e) {
                log('[mlb] live boards snapshot failed:', String(e?.message ?? e).slice(0, 120));
              }
            }
          }
        } catch (e) {
          failures += 1;
          log(`[${lg.slug}] poll failed (${failures}):`, e.message);
          // THE LEDGER SAYS SO NOW, not at window close: a window can last all day. ok=false and
          // the provider_error (status code + endpoint name only) go on the open window row.
          window.pollFailures += 1;
          providerError = parseProviderError(e?.message) ?? providerError;
          if (windowId != null) {
            await sql`UPDATE sync_runs SET ok = false,
                      summary = ${JSON.stringify({ ...window, ...(providerError ? { provider_error: providerError } : {}) })}::jsonb
                      WHERE id = ${windowId}`.catch(() => {});
          }
          if (failures >= ALERT_AFTER_FAILURES) {
            const { maybeAlert } = await import('../../lib/pollers/alerts.js');
            await maybeAlert(sql, {
              source: `live-poller-${lg.slug}`,
              subject: `live poller: ${failures} consecutive fetch failures`,
              body: String(e?.message ?? e).slice(0, 800),
            }).catch(() => {});
            failures = 0;
          }
        }
      }

      // --- MLB starters, 36 hours ahead (tue-4) -------------------------------
      // IN EVERY STATE, like the heartbeat, because the pre-kick pass only sees
      // a game four hours out and the starters are announced a day ahead: the
      // card and October's arm picker read metadata.probables all morning.
      // One BDL call per 25 games, every fifteen minutes. Contained.
      if (lg.slug === 'mlb' && Date.now() - lastProbables >= PROBABLES_MS) {
        lastProbables = Date.now();
        try {
          const r = await refreshMlbProbables({ sql, now: new Date() });
          if (r.considered) pending += Math.ceil(r.considered / 25);
          if (r.wrote) log(`[mlb] probables refreshed games=${r.considered} wrote=${r.wrote}`);
        } catch (e) {
          log('[mlb] probables refresh failed:', String(e?.message ?? e).slice(0, 120));
        }
      }
    });
    if (bdlErrors.length) {
      window.bdlErrors += bdlErrors.length;
      try {
        const rep = await reportBdlErrors(sql, { source: `live-poller-${lg.slug}`, kind: 'bdl-errors', bdlErrors, context: `league: ${lg.slug}` });
        log(`[${lg.slug}] tick FAILED on the secondary feed (${rep?.folded ? 'counted on this hour\'s' : 'new'} row #${rep?.id ?? '?'}): ${rep?.error ?? ''}`);
      } catch (e) {
        log(`[${lg.slug}] secondary-feed failure report failed:`, String(e?.message ?? e).slice(0, 120));
      }
    }

    // --- heartbeat + quota flush -----------------------------------------
    if (Date.now() - lastBeat >= HEARTBEAT_MS) {
      const total = pending ? await addCalls(sql, lg.slug, pending, now).catch(() => null) : spent;
      pending = 0; lastBeat = Date.now();
      await heartbeat(lg.slug, decision.state, { ...(providerError ? { provider_error: providerError } : {}), callsToday: total, cap: DEFAULT_CAP[lg.slug], live: decision.liveCount, ...(stats ? { statsCalls: statsCallsToday } : {}), ...(nflPlays ? { nflPlaysAt: nflPlays.lastOkAt } : {}) }).catch(() => {});
      if (overCap(total, lg.slug)) {
        const { maybeAlert } = await import('../../lib/pollers/alerts.js');
        await maybeAlert(sql, {
          source: `live-poller-${lg.slug}`,
          subject: `live poller: ${lg.slug} hit its daily provider cap`,
          body: `${total} calls today against a cap of ${DEFAULT_CAP[lg.slug]}. Polling continues at the 5-minute cadence.`,
        }).catch(() => {});
      }
    }

    await sleep(sleepUntilNext(decision, now) * 1000);
  }
}

// THE BOOT CHECK (lib/ops/bootCheck.mjs): with --boot-check, everything above
// has been imported and built - the 5 Oct TDZ died above this line - and the
// process exits 0 here, before the first loop, lock, connection or ledger row.
// Without the flag this returns and the poller starts. Keep it the last thing
// before the loops start.
await bootCheckGate('live-poller', [() => import('../../lib/pollers/alerts.js')]);

log(`live-poller starting: pid=${process.pid} head=${HEAD} leagues=${LEAGUES.map((l) => l.slug).join(',')}`);

for (const lg of LEAGUES) {
  loop(lg).catch(async (e) => { console.error(`[${lg.slug}] loop died:`, e); await recordWithin('live-poller', e); process.exit(1); });
}

// --- who watches the watchdog (sun-8) -------------------------------------
// Once an hour, OFF every league loop: is the daily cron watchdog still
// passing? checkWatchdogAlive never throws, and this loop catches anyway - it
// can log, it can never take the poller down (lib/ops/watchdogWatch.js).
(async function watchTheWatchdog() {
  const since = new Date();   // the 26h clock starts no earlier than this process
  for (;;) {
    try {
      const { maybeAlert } = await import('../../lib/pollers/alerts.js');
      const r = await checkWatchdogAlive({ sql, since, alert: (a) => maybeAlert(sql, a) });
      if (r.error) log('[watchdog-watch] check failed:', r.error);
      else if (r.stale) log(`[watchdog-watch] cron watchdog STALE, last ${r.last}${r.skipped ? ` (${r.skipped})` : ' - alerted'}`);
    } catch (e) {
      log('[watchdog-watch] check failed:', String(e?.message ?? e).slice(0, 120));
    }
    await sleep(WATCHDOG_CHECK_MS);
  }
})().catch(() => {});
log('live-poller up:', LEAGUES.map((l) => l.slug).join(', '));
