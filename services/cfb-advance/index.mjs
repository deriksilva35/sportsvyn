// services/cfb-advance/index.mjs - the CFP bracket advance job (run-cfp-1).
//
// Runs the postseason import against PROD, writes ONE journal line, and asks a
// human for help only when a series with two known clubs could not be given a
// round. Started by systemd (sportsvyn-cfb-advance@<trigger>.service): the
// 13:00Z timer (@timer) and the live poller's stage-over kick (@event), or by hand
// (@manual). See CLAUDE.md, "MLB postseason" (the same shape).
//
// PROD ONLY, BY THE SAME PRELOAD EVERY DROPLET SERVICE USES
// (services/_preload/prod-db.mjs sets DATABASE_URL from PROD_DATABASE_URL before
// any import) - which is also what the import's own guard (fa80e73) requires.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireLock } from '../../lib/ops/runLock.js';
import {
  parseImportOutput, journalLine, cfbSeasonOf, listingVerdict, CFP_LISTING_DEADLINE, LISTED_SQL,
  etDay, unlistedEventId, roundOpenEventId,
} from '../../lib/football/advance.js';
import { bootCheckGate } from '../../lib/ops/bootCheck.mjs';
import { installAppErrorHooks } from '../../lib/ops/appErrors.js';

// Uncaught errors -> app_errors, then exit 1 as node would (lib/ops/appErrors.js).
installAppErrorHooks('cfb-advance');

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const flag = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const trigger = flag('--trigger') ?? 'manual';
// January games belong to the autumn season (cfbSeasonOf), not the calendar year.
const season = Number(flag('--season') ?? cfbSeasonOf());
const LOCK = path.join(process.env.XDG_RUNTIME_DIR || '/tmp', 'sportsvyn-cfb-advance.lock');

if (!process.env.PROD_DATABASE_URL || process.env.DATABASE_URL !== process.env.PROD_DATABASE_URL) {
  console.log(`[cfb-advance] ${trigger} REFUSED: DATABASE_URL is not PROD - run through services/_preload/prod-db.mjs`);
  process.exit(1);
}

// THE BOOT CHECK (lib/ops/bootCheck.mjs): with --boot-check, exit 0 here -
// after the PROD guard, before the lock, the import and any alert - having
// loaded every module alert() imports lazily. A no-op otherwise.
await bootCheckGate('cfb-advance', [
  () => import('../../lib/db.js'), () => import('../../lib/pollers/alerts.js'),
  () => import('../../lib/push/notify.js'), () => import('../../lib/admin/gate.js'),
  () => import('../../lib/bracketGame/contest.js'), () => import('../../lib/bracketGame/settle.js'),
]);

const lock = acquireLock(LOCK);
if (!lock.ok) { console.log(`[cfb-advance] ${trigger} SKIPPED: another run holds the lock (pid ${lock.holder})`); process.exit(0); }

let exitCode = 0;
try {
  const r = spawnSync(process.execPath, ['scripts/cfb-postseason-import.mjs', '--prod', '--apply', String(season)], {
    cwd: REPO, env: process.env, encoding: 'utf8', timeout: 10 * 60 * 1000, maxBuffer: 16 * 1024 * 1024,
  });
  const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const s = parseImportOutput(text);
  // CHECK 1 (Derik, 6 Dec): are the CFP games in CFBD yet? Read-only; logged on the journal line.
  s.listed = await listedInCfbd(season);
  s.listing = s.listed == null ? null : listingVerdict({ listed: s.listed, deadline: CFP_LISTING_DEADLINE[season] ?? null });
  console.log(journalLine(s, { trigger }));
  if (s.listing === 'overdue') await unlistedAlert();
  // CHECK 2: this run opened Rd 1 -> tell Derik to list it (RUN_CFP_LOBBY). Never flipped from here.
  if (s.opened.rounds.includes('first_round')) await roundOpenAlert('first_round');
  if (r.status !== 0 || !s.applied) {
    exitCode = 1;
    await alert(`[cfb-advance] import did not apply (exit ${r.status ?? r.signal})`, text.split('\n').slice(-30).join('\n'));
  } else if (s.unplaced.length) {
    // THE FAILURE THAT NEEDS A HUMAN: two known clubs, no round. Everything else
    // - placeholders for undecided series, a round that is not whole yet - is
    // the bracket filling in and settles on a later run by itself.
    await alert(`CFP import: ${s.unplaced.join(', ')} unplaced`, text.split('\n').slice(-40).join('\n'), s.unplaced);
  }
  // THE BRACKET (The Bracket · CFP): open / re-time its contest, then settle it. Each step in its own
  // try/catch - a failure is a journal line and never fails the advance.
  await bracketSteps(season);
} finally {
  lock.release();
}
process.exit(exitCode);

/** CFP games CFBD has listed for the season (rows with a cfbd_game_id), or null if the read failed. */
async function listedInCfbd(yr) {
  try {
    const { sql } = await import('../../lib/db.js');
    const [r] = await sql.query(LISTED_SQL, [yr]);
    return Number(r?.n ?? 0);
  } catch (e) { console.log(`[cfb-advance] cfbd listing read failed: ${String(e?.message ?? e).slice(0, 120)}`); return null; }
}

/**
 * PAST THE DEADLINE WITH NO CFP GAME IN CFBD: push + email Derik, ONCE PER ET DAY (the timer runs
 * at 13:00Z and 20:05Z; the email's 6 h window alone would let both through, so today's ledger row
 * is checked first; the push dedupes on its event id, which carries the day). It never inserts:
 * the fallback is run by hand (scripts/cfp-manual-schedule.mjs; CLAUDE.md "CFP: the two daily checks").
 */
async function unlistedAlert() {
  const day = etDay();
  const subject = `CFP games still not in CFBD - run manual fallback (${day})`;
  try {
    const { sql } = await import('../../lib/db.js');
    const [seen] = await sql`SELECT 1 FROM sync_runs WHERE source = 'cfb-advance-unlisted' AND kind = 'alert' AND summary->>'subject' = ${subject} LIMIT 1`;
    if (seen) return;
    const { maybeAlert } = await import('../../lib/pollers/alerts.js');
    await maybeAlert(sql, { source: 'cfb-advance-unlisted', subject, body: [
      `No CFP game for ${season} is in our matches with a cfbd_game_id, and the deadline (${CFP_LISTING_DEADLINE[season]}) has passed.`,
      'Run the manual fallback by hand (dry run first): scripts/cfp-manual-schedule.mjs <games.json> --prod, then --apply,',
      'then the postseason import. See CLAUDE.md, "CFP: the two daily checks". Nothing was inserted by this job.',
    ].join('\n') });
  } catch (e) { console.log(`[cfb-advance] unlisted email failed: ${String(e?.message ?? e).slice(0, 120)}`); }
  await adminPush(unlistedEventId(season), {});
}

/** A Run round opened this run (only Rd 1 is asked for): push + email, once (the push id is the round). */
async function roundOpenAlert(round) {
  try {
    const { sql } = await import('../../lib/db.js');
    const { maybeAlert } = await import('../../lib/pollers/alerts.js');
    await maybeAlert(sql, { source: 'cfb-advance-round-open', subject: `CFP Rd 1 open - turn on RUN_CFP_LOBBY (${season})`,
      body: 'The Run · CFP round 1 was opened by cfb-advance. It is open by link only until RUN_CFP_LOBBY=on in Vercel production (then redeploy).' });
  } catch (e) { console.log(`[cfb-advance] round-open email failed: ${String(e?.message ?? e).slice(0, 120)}`); }
  await adminPush(roundOpenEventId(season, round), {});
}

async function adminPush(eventId, params) {
  try {
    const { notifyPersonalized } = await import('../../lib/push/notify.js');
    const { ADMIN_USER_IDS } = await import('../../lib/admin/gate.js');
    const res = await notifyPersonalized(eventId, ADMIN_USER_IDS.map((userId) => ({ userId, params })));
    console.log(`[cfb-advance] push ${eventId}: ${JSON.stringify(res)}`);
  } catch (e) { console.log(`[cfb-advance] push ${eventId} failed: ${String(e?.message ?? e).slice(0, 120)}`); }
}

async function alert(subject, body, unplaced = null) {
  // BOTH CHANNELS, EACH CONTAINED: the email is the existing operator alert
  // (lib/pollers/alerts.js, rate-limited per source); the push reaches the
  // admin account's device (lib/admin/gate.js ADMIN_USER_IDS), once per event id.
  try {
    const { sql } = await import('../../lib/db.js');
    const { maybeAlert } = await import('../../lib/pollers/alerts.js');
    await maybeAlert(sql, { source: 'cfb-advance', subject, body });
  } catch (e) { console.log(`[cfb-advance] email alert failed: ${String(e?.message ?? e).slice(0, 120)}`); }
  if (!unplaced) return;
  try {
    const { notifyPersonalized } = await import('../../lib/push/notify.js');
    const { ADMIN_USER_IDS } = await import('../../lib/admin/gate.js');
    const series = unplaced.join(', ');
    const res = await notifyPersonalized(`ops-cfp-unplaced:${season}:${unplaced.join('+')}`,
      ADMIN_USER_IDS.map((userId) => ({ userId, params: { series } })));
    console.log(`[cfb-advance] push: ${JSON.stringify(res)}`);
  } catch (e) { console.log(`[cfb-advance] push failed: ${String(e?.message ?? e).slice(0, 120)}`); }
}

/** The Bracket's two steps after the import, each contained (see lib/bracketGame/). */
async function bracketSteps(yr) {
  let contest = null;
  try {
    const { ensureBracketContest, bracketContest } = await import('../../lib/bracketGame/contest.js');
    const r = await ensureBracketContest('cfb', yr);
    console.log(`[cfb-advance] bracket ensure: ${r.created ? 'created' : r.reason ?? 'ok'}${r.moved ? ' (lock moved)' : ''}`);
    contest = await bracketContest('cfb', yr);
  } catch (e) { console.log(`[cfb-advance] bracket ensure failed: ${String(e?.message ?? e).slice(0, 120)}`); }
  try {
    if (!contest) return;
    const { settleBracket } = await import('../../lib/bracketGame/settle.js');
    const r = await settleBracket(contest);
    console.log(`[cfb-advance] bracket settle: ${r.entries} entries / ranked ${r.ranked}${r.settled ? ' / settled' : ''}`);
  } catch (e) { console.log(`[cfb-advance] bracket settle failed: ${String(e?.message ?? e).slice(0, 120)}`); }
}
