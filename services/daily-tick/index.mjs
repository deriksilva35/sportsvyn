// services/daily-tick/index.mjs — the systemd timer's own entrypoint.
// One-shot: ensures today's v2 edition exists and fires whichever of
// daily-live/daily-revealed is due, then exits. The TIMER owns the 5-minute
// cadence (services/daily-tick/systemd/) - this file runs exactly once.
//
// DATABASE_URL IS SET BY THE UNIT'S OWN --import, NOT IN THIS FILE. The
// systemd unit runs `node --import ./services/_preload/prod-db.mjs
// services/daily-tick/index.mjs` - that preload sets process.env.DATABASE_URL
// from PROD_DATABASE_URL and exits 1 if it is missing, fully resolved before
// THIS module's own imports load at all. An in-file assignment used to live
// here instead; it moved to the shared preload so every droplet service uses
// the SAME mechanism (services/live-poller/index.mjs's own bug - lib/wire/
// emit.js importing the shared lib/db.js instead of a PROD-scoped client -
// is exactly what a per-file assignment does not protect against, since it
// only ever covered THIS file's own top-level state, never a transitively
// imported module reading process.env.DATABASE_URL on its own).

const { execSync } = await import('node:child_process');

// Uncaught errors -> app_errors, then exit 1 as node would (lib/ops/appErrors.js).
const { installAppErrorHooks, recordWithin } = await import('../../lib/ops/appErrors.js');
installAppErrorHooks('daily-tick');

// THE RUNNING COMMIT (defect 4) - same reason as the poller's: a scheduled
// process runs whatever was on disk when it started, and nothing on the
// outside says which commit that was. 89b168e sat on disk unused for 22
// hours because no log line anywhere named the SHA in use.
const HEAD = (() => {
  try { return execSync('git rev-parse --short HEAD', { cwd: process.cwd() }).toString().trim(); }
  catch { return 'unknown'; }
})();
console.log(new Date().toISOString(), `daily-tick starting: pid=${process.pid} head=${HEAD}`);

const { neon } = await import('@neondatabase/serverless');
const { tick } = await import('../../lib/daily/seasonBoardTick.js');
// THE NFL INJURY SYNC rides this tick (3 Dec): it runs itself every 30 min and in the 2 h before each
// Run NFL lock (lib/run/nflInjuries.js syncDue), recorded in sync_runs and alerted on failure. Never throws.
const { maybeSyncNflInjuries } = await import('../../lib/run/nflInjuries.js');

// THE BOOT CHECK (lib/ops/bootCheck.mjs): with --boot-check, exit 0 here,
// imported and built, before the tick writes anything. A no-op otherwise.
const { bootCheckGate } = await import('../../lib/ops/bootCheck.mjs');
await bootCheckGate('daily-tick');

const sql = neon(process.env.DATABASE_URL);
const now = new Date().toISOString();

const inj = await maybeSyncNflInjuries(sql, { now: new Date(now) });
if (inj.ran) console.log(`[daily-tick] nfl-injuries ${inj.why} ok=${inj.ok} run=${inj.id}`);

try {
  const r = await tick(sql, now);
  console.log(
    `[daily-tick] ${now} ensured=${r.ensured?.edition_date ?? 'n/a'} `
    + `live=${r.live.map((x) => x.edition).join(',') || 'none'} `
    + `revealed=${r.revealed.map((x) => x.edition).join(',') || 'none'} `
    + `morning=${r.morning.map((x) => `${x.eventId}(${x.recipients})`).join(',') || 'none'}`
    + (r.morningError ? ` morningError=${r.morningError}` : ''),
  );
} catch (e) {
  console.error(`[daily-tick] ERROR: ${e.message}`);
  await recordWithin('daily-tick', e);
  process.exit(1);
}
