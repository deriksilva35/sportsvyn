// crew/lib/dataKeeper.mjs - data-keeper: DRY RUN ONLY of the top unchecked job in docs/crew/data-queue.md.
//
// It runs the job's EXISTING script with the job's dry-run command, as `node scripts/<x>.mjs <args>`
// from the repo checkout, with DATABASE_URL = CREW_READER_URL (the read-only crew_reader role, so a
// script that tried to write would be refused by the database as well as by this file). It never
// passes an apply flag: a queue entry whose dry-run command carries one is refused (exit 2), and the
// apply command is only PRINTED for Derik to run by hand.
//
// Output: counts before/after, 10 sample rows, the dry-run file path, `APPLY: <command>`, SUMMARY.
// Exit 1 when the data contradicts itself (see contradictions()).
//
// A REJECTED JOB IS NEVER PROPOSED AGAIN ON THE SAME DATA (dk-rejected-job, 2 Dec 2026: the 2000-2001
// backfill was rejected in AVLIS on Dec 1 and Dec 2 and re-filed anyway, because this script always
// took the top unchecked job and the Data Keeper - no arguments, no queue edits - could not skip it).
// The queue entry carries `- rejected: <YYYY-MM-DD> fp=<12 hex>`, written by Derik's session. Each run
// still dry-runs a rejected job (seconds) and fingerprints the result (fingerprint(): the totals lines
// only, never the noisy ones); the same fingerprint = the data has not changed = skip it and move down
// the queue. A different fingerprint = the data changed, so it is proposed again, saying it was rejected.
// `rejected: <date>` with no fp = skipped without running until the line is removed.
// SUMMARY carries fp=<the proposed job's fingerprint> skipped=<rejected jobs passed over>.
//
// A FAILING JOB IS NOT A SETUP ERROR (dk-skip-failed-job, Derik's ruling 4 Dec 2026: skip and carry on).
// Run e444c33d stopped the whole night with exit 2 because the team-colours dry run exited 1 (no CFBD key
// on the crew host). Now:
//   - a job whose dry-run exits non-zero (or is killed at the timeout) is recorded - `failed:` line with
//     the job, exit code, log path, then up to 3 `  error:` lines - left unticked, and the night moves on
//     to the next unchecked job. SUMMARY `failed=<n>`.
//   - SETUP failures still stop the run with exit 2: no reader URL, no queue checkout, the keeper checkout
//     not at its pin (below), a queue entry that is refused or has no apply command, a dry run whose output
//     has no totals line its parser knows.
//   - TWO job failures in a row in one run: stop, exit 3, status=stopped, both named.
//   - THE SAME JOB FAILING 3 NIGHTS RUNNING (its own dry-run files, ~/crew/data/<date>-<job>.txt, `# exit:`
//     not 0, on consecutive days): a `BLOCK:` line. Derik's session then writes `blocked: <date> ...` under
//     the job in data-queue.md (as with `rejected:`); a job with a `blocked:` line is skipped without
//     running until someone removes it. Until the line lands, the job is HELD (not run; the day's file says
//     `# exit: held`, so the streak holds). SUMMARY `blocked=<jobs that need the line>`.
//   - SKIPPED IS NOT DONE AND NOT FAILED (CrewOS review of #146/#147): a dry run that exits 4, or exits 0
//     but reports anything "not checked", is a `skipped: <job> (<reason>)` line - no card (so nothing is
//     ever approved or ticked on a partial check), the job stays unticked, and it counts toward neither
//     the two-in-a-row stop nor the 3-night BLOCK (a skipped night breaks a failure streak).
//
// TWO CHECKOUTS (dk-keeper-pin, Derik's ruling 4 Dec 2026). The QUEUE is read from sportsvyn-main, which
// tracks main, so `rejected:` / `blocked:` lines apply without an install. Job SCRIPTS run ONLY from the
// pinned keeper checkout (~/crew/worktrees/sportsvyn-keeper at ~/crew/keeper.pin; common.mjs keeperCheckout),
// which only the ops install box moves. HEAD != pin, or no readable pin: exit 2 before any job. A job whose
// script is not in the pinned checkout is `skipped: <job> (not in pinned sha: scripts/x.mjs)` - neither a
// failure nor counted toward the stop or the BLOCK; it runs once an install moves the pin past it.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, requireReaderUrl, readToken, redact, repoRoot, keeperCheckout, SetupError } from './common.mjs';
import { query, num } from './db.mjs';

export const JOB_TIMEOUT_MS = 20 * 60_000;
export const SAMPLE_ROWS = 10;

// ---------------------------------------------------------------------------
// The queue. PURE.
// ---------------------------------------------------------------------------
/** `- [ ] **title**` + indented `key: value` lines -> [{ checked, title, id, fields }]. */
export function parseQueue(md) {
  const jobs = [];
  let cur = null;
  for (const line of String(md).split('\n')) {
    const head = line.match(/^- \[( |x|X)\]\s+\*\*(.+?)\*\*/);
    if (head) {
      cur = { checked: head[1] !== ' ', title: head[2].trim(), id: head[2].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), fields: {} };
      jobs.push(cur);
      continue;
    }
    const f = cur && line.match(/^\s+-\s+([a-z-]+):\s*(.+?)\s*$/);
    if (f) cur.fields[f[1]] = f[2].replace(/^`(.*)`$/, '$1');
  }
  return jobs;
}

export const topUnchecked = (jobs) => jobs.find((j) => !j.checked) ?? null;

/** PURE. `node scripts/x.mjs a b` -> argv for spawn, or throws. Refuses any apply flag and anything but a repo script. */
export function dryRunArgv(cmd) {
  const t = String(cmd ?? '').trim().split(/\s+/);
  if (t[0] !== 'node' || !/^scripts\/[A-Za-z0-9._-]+\.mjs$/.test(t[1] ?? '')) throw new SetupError('dry-run must be `node scripts/<name>.mjs ...`', 'not_found', 'data-queue');
  const rest = t.slice(2);
  if (rest.some((a) => /apply/i.test(a))) throw new SetupError('the dry-run command carries an apply flag: refused', 'not_found', 'data-queue');
  if (rest.some((a) => !/^[A-Za-z0-9=_.:,/-]+$/.test(a))) throw new SetupError('dry-run argument not allowed', 'not_found', 'data-queue');
  return [t[1], ...rest];
}

// ---------------------------------------------------------------------------
// Parsers, one per script (named by the queue's `parser:` field). PURE.
// ---------------------------------------------------------------------------
const PARSERS = {
  // TOTALS 2000-2001: rows=.. exact=.. created=.. ambiguous=.. defenseOnly=.. gamesConflict=..
  // gamesConflict > 0 means two sources disagree on games played for the same player-season.
  'footballdb-import': (out) => {
    const totals = out.match(/^TOTALS .*?gamesConflict=(\d+)/m);
    const written = [...out.matchAll(/^\s+written=(\d+)/gm)].reduce((a, m) => a + Number(m[1]), 0);
    return { wouldChange: written, gamesConflict: totals ? Number(totals[1]) : 0, parsed: !!totals };
  },
  // SUMMARY lines: `  epl  none 20 -> 0   primary-only/half 0 -> 0   fill 20   unfilled 0`
  'team-colours-fill': (out) => {
    let before = 0; let after = 0; let fill = 0; let seen = 0;
    for (const m of out.matchAll(/^\s+(cfb|epl)\s+none (\d+) -> (\d+)\s+primary-only\/half (\d+) -> (\d+)\s+fill (\d+)/gm)) {
      seen++; before += Number(m[2]) + Number(m[4]); after += Number(m[3]) + Number(m[5]); fill += Number(m[6]);
    }
    return { before, after, wouldChange: fill, parsed: seen > 0 };
  },
};

// The lines a job's fingerprint is made of, per parser: the totals, never the process ids, warnings or
// the order of ids inside an AMBIGUOUS list (those differ every night on the same data).
const FP_LINES = {
  'footballdb-import': /^TOTALS |^\s+written=/,
  'team-colours-fill': /^\s+(cfb|epl)\s+none |^\s+(FILL|UNFILLED)\s/,
};

/** PURE. 12 hex: the job's dry-run command + its totals lines (trimmed, sorted). Same data -> same fp. */
export function fingerprint(job, out) {
  const re = FP_LINES[job?.fields?.parser] ?? /^TOTALS |^SUMMARY /;
  const lines = String(out).split('\n').filter((l) => re.test(l)).map((l) => l.trim().replace(/\s+/g, ' ')).sort();
  return createHash('sha256').update(`${job?.fields?.['dry-run'] ?? ''}\n${lines.join('\n')}`).digest('hex').slice(0, 12);
}

/** PURE. The queue's `rejected:` field -> { date, fp|null }, or null when the job is not rejected. */
export function rejectionOf(job) {
  const v = job?.fields?.rejected;
  if (!v) return null;
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})(?:\s+fp=([0-9a-f]{12}))?\b/);
  return { date: m?.[1] ?? String(v).slice(0, 10), fp: m?.[2] ?? null };
}

export const BLOCK_AFTER_NIGHTS = 3;
export const EXIT_SKIPPED = 4;

/** PURE. Why a finished dry run is SKIPPED (exit 4, or any "not checked" line), or null. */
export function skipReasonOf(code, out) {
  const text = String(out);
  const said = text.match(/^SKIPPED:\s*(.+?)\s*$/m)?.[1];
  const notChecked = text.match(/not checked\b[\s:-]*([^\n;()]*)/i);
  if (code !== EXIT_SKIPPED && !(code === 0 && notChecked)) return null;
  const why = said ?? (notChecked ? `not checked - ${notChecked[1].trim() || 'see the log'}`.replace(/ - $/, '') : `exit ${EXIT_SKIPPED}`);
  return why.slice(0, 160);
}
export const ERROR_LINES = 3;

/** PURE. The queue's `blocked:` field -> { date, note }, or null. */
export function blockedOf(job) {
  const v = job?.fields?.blocked;
  if (!v) return null;
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})\s*(.*)$/);
  return { date: m?.[1] ?? String(v).slice(0, 10), note: m?.[2] ?? '' };
}

/** PURE. The first error lines of a failed dry run: lines that say error/fail, else the last lines. Node's noise dropped. */
export function errorLines(out, n = ERROR_LINES) {
  const ls = String(out).split('\n').map((l) => l.trim()).filter(Boolean)
    .filter((l) => !/^\(node:\d+\)|^Reparsing as ES module|^To eliminate this warning|--trace-warnings|^at\s|^Node\.js v\d/.test(l));
  // A thrown error's own line (`Error: ...`, `TypeError: ...`, `x: ERROR ...`) first, then any line that says so.
  const thrown = ls.filter((l) => /^[A-Za-z]*(Error|Exception)\b:|\bERROR\b/.test(l));
  const hits = thrown.length ? thrown : ls.filter((l) => /\b(error|exception|refused|failed|fatal|cannot)\b/i.test(l));
  return (hits.length ? hits.slice(0, n) : ls.slice(-n)).map((l) => l.slice(0, 200));
}

const DAY_MS = 86_400_000;
const dayBefore = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

/** The `# exit:` value at the top of a dry-run file (first 512 bytes only), or null. */
function exitOf(file) {
  if (!existsSync(file)) return null;
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(512);
    const n = readSync(fd, buf, 0, 512, 0);
    return buf.subarray(0, n).toString('utf8').match(/^# exit: (\S+)/m)?.[1] ?? null;
  } finally { closeSync(fd); }
}

/** Consecutive days ending at `day` on which this job's dry run failed (or was held). Newest first. */
export function failStreak(dir, jobId, day, max = 60) {
  const out = [];
  for (let d = day; out.length < max; d = dayBefore(d)) {
    const e = exitOf(join(dir, `${d}-${jobId}.txt`));
    if (e === null || e === '0' || e === String(EXIT_SKIPPED)) break;   // a clean or SKIPPED night ends a streak
    out.push(d);
  }
  return out;
}

/** PURE. The BLOCK line for a job that failed `nights` running. */
export const blockLine = (job, nights, code) =>
  `BLOCK: ${job.title} failed ${nights.length} nights running (${[...nights].reverse().join(', ')}): Derik's session writes "  - blocked: ${nights[0]} failed ${nights.length} nights (exit ${code})" under it in docs/crew/data-queue.md`;

/** PURE. Lines that say the data disagrees with itself. */
export function contradictions(out, parsed) {
  const found = [...String(out).matchAll(/^\s*(CONTRADICTION|CONFLICT)\b.*$/gim)].map((m) => m[0].trim());
  if (parsed?.gamesConflict > 0) found.push(`gamesConflict=${parsed.gamesConflict}`);
  return found;
}

/** PURE. First n lines matching the job's sample regex. */
export function sampleRows(out, pattern, n = SAMPLE_ROWS) {
  let re; try { re = new RegExp(pattern ?? '^\\s+\\S'); } catch { re = /^\s+\S/; }
  return String(out).split('\n').filter((l) => re.test(l)).slice(0, n);
}

/** PURE. Everything the report needs from one finished dry run. */
export function assess(job, out, rowsBeforeDb = null) {
  const parser = PARSERS[job.fields.parser];
  if (!parser) throw new SetupError(`unknown parser "${job.fields.parser ?? ''}" for job ${job.id}`, 'not_found', 'data-queue');
  const p = parser(out);
  if (!p.parsed) throw new SetupError('the dry-run output has no totals line this parser knows', 'not_found', 'dry-run-totals');
  const rowsBefore = p.before ?? rowsBeforeDb;
  const rowsAfter = p.after ?? (rowsBefore === null ? null : Math.max(rowsBefore, p.wouldChange));
  const bad = contradictions(out, p);
  return { rowsBefore, rowsAfter, wouldChange: p.wouldChange, contradictions: bad, samples: sampleRows(out, job.fields.sample) };
}

// ---------------------------------------------------------------------------
// Running it.
// ---------------------------------------------------------------------------
function runScript(root, argv, env, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, argv, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const kill = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => { clearTimeout(kill); resolve({ code, out }); });
    child.on('error', (e) => { clearTimeout(kill); resolve({ code: 127, out: String(e.message) }); });
  });
}

/** Rows already in the table the footballdb job writes, for the seasons in its command. */
async function footballdbRowsBefore(url, cmdArgs) {
  const m = cmdArgs.find((a) => /^\d{4}(-\d{4})?$/.test(a));
  if (!m) return null;
  const [lo, hi] = m.includes('-') ? m.split('-').map(Number) : [Number(m), Number(m)];
  const [r] = await query(url, 'SELECT count(*)::int AS n FROM nfl_player_season_totals WHERE season_year BETWEEN $1 AND $2', [lo, hi]);
  return num(r?.n);
}

export async function main({ argv, env }) {
  parseArgs(argv, []);
  const url = requireReaderUrl(env);
  const { root } = keeperCheckout(env);   // scripts run ONLY from here; HEAD != pin -> exit 2, nothing runs
  const queueRoot = repoRoot(env);         // the queue tracks main
  const jobs = parseQueue(readFileSync(join(queueRoot, 'docs', 'crew', 'data-queue.md'), 'utf8')).filter((j) => !j.checked);
  const dir = env.CREW_DATA_DIR || join(homedir(), 'crew', 'data');
  const today = /^\d{4}-\d{2}-\d{2}$/.test(env.CREW_TODAY ?? '') ? env.CREW_TODAY : new Date().toISOString().slice(0, 10);
  const skipped = [];
  const failed = [];   // { job, code, file, errors }
  const blocks = [];   // BLOCK lines: jobs that need the `blocked:` line
  const failLines = () => failed.flatMap((f) => [`failed: ${f.job.title} exit=${f.code} log=${f.file}`, ...f.errors.map((e) => `  error: ${e}`)]);
  const head = () => [...skipped, ...failLines(), ...blocks];
  const noCard = (status, code, extra = []) => ({
    lines: [...head(), ...extra],
    summary: { status, job: '-', rows_before: '-', rows_after: '-', would_change: '-', dry_run: '-', fp: '-', skipped: skipped.length, failed: failed.length, blocked: blocks.length },
    code,
  });
  if (!jobs.length) return noCard('ok', 0, ['data queue is empty: nothing to do']);

  const childEnv = { PATH: env.PATH ?? '/usr/bin:/bin', HOME: env.HOME ?? homedir(), DATABASE_URL: url };
  const cfbd = readToken('cfbd.token', env);
  if (cfbd) childEnv.CFBD_API_KEY = cfbd;
  let inARow = 0;

  for (const job of jobs) {
    const rejected = rejectionOf(job);
    if (rejected && !rejected.fp) { skipped.push(`skipped: ${job.title} (rejected ${rejected.date})`); continue; }
    const blocked = blockedOf(job);
    if (blocked) { skipped.push(`skipped: ${job.title} (blocked ${blocked.date})`); continue; }
    const argvJob = dryRunArgv(job.fields['dry-run']);
    if (!job.fields.apply) throw new SetupError(`job ${job.id} has no apply command to hand to Derik`, 'not_found', 'data-queue');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${today}-${job.id}.txt`);
    if (!existsSync(join(root, argvJob[0]))) {   // queued on main, not yet installed: skipped, not failed
      const why = `not in pinned sha: ${argvJob[0]}`;
      writeFileSync(file, `# ${job.title}\n# dry run: ${job.fields['dry-run']}\n# exit: ${EXIT_SKIPPED}\n# skipped: ${why}\n\nnot run\n`);
      skipped.push(`skipped: ${job.title} (${why})`);
      continue;
    }

    // Failed the last BLOCK_AFTER_NIGHTS nights and no `blocked:` line yet: held, not run again.
    const prior = failStreak(dir, job.id, dayBefore(today));
    if (prior.length >= BLOCK_AFTER_NIGHTS) {
      writeFileSync(file, `# ${job.title}\n# dry run: ${job.fields['dry-run']}\n# exit: held\n\nnot run: failed ${prior.length} nights running; waiting for the blocked: line\n`);
      skipped.push(`skipped: ${job.title} (held: failed ${prior.length} nights running, not run)`);
      blocks.push(blockLine(job, [today, ...prior], exitOf(join(dir, `${prior[0]}-${job.id}.txt`))));
      continue;
    }

    const { code, out } = await runScript(root, argvJob, childEnv, env.CREW_JOB_TIMEOUT_MS ? Number(env.CREW_JOB_TIMEOUT_MS) : JOB_TIMEOUT_MS);
    const clean = redact(out);
    const exit = code === null ? 'timeout' : code;
    const skip = skipReasonOf(code, clean);
    writeFileSync(file, `# ${job.title}\n# dry run: ${job.fields['dry-run']}\n# exit: ${skip ? EXIT_SKIPPED : exit}\n${skip ? `# skipped: ${skip}\n` : ''}\n${clean}`);

    if (skip) { skipped.push(`skipped: ${job.title} (${skip})`); continue; }   // neither a failure nor a reset
    if (code !== 0) {
      failed.push({ job, code: exit, file, errors: errorLines(clean) });
      const nights = failStreak(dir, job.id, today);
      if (nights.length >= BLOCK_AFTER_NIGHTS) blocks.push(blockLine(job, nights, exit));
      inARow += 1;
      if (inARow >= 2) {
        const [a, b] = failed.slice(-2);
        return noCard('stopped', 3, [`stopped: two jobs failed in a row (${a.job.title}; ${b.job.title})`]);
      }
      continue;
    }
    inARow = 0;

    const fp = fingerprint(job, clean);
    if (rejected && rejected.fp === fp) { skipped.push(`skipped: ${job.title} (rejected ${rejected.date}, data unchanged, fp=${fp})`); continue; }

    let before = null;
    if (job.fields.parser === 'footballdb-import') before = await footballdbRowsBefore(url, argvJob.slice(1));
    const a = assess(job, clean, before);
    const bad = a.contradictions.length > 0;
    const lines = [
      ...head(),
      `job: ${job.title}`,
      ...(rejected ? [`previously rejected ${rejected.date} (fp=${rejected.fp}); the data has changed since (fp=${fp})`] : []),
      `counts: before=${a.rowsBefore ?? '-'} after=${a.rowsAfter ?? '-'} would_change=${a.wouldChange}`,
      `sample rows (${a.samples.length} of ${SAMPLE_ROWS}):`,
      ...a.samples.map((x) => `  ${x.trim()}`),
      ...(bad ? ['CONTRADICTIONS:', ...a.contradictions.map((c) => `  ${c}`)] : []),
      `dry run output: ${file}`,
      `APPLY: ${job.fields.apply}`,
    ];
    return {
      lines,
      summary: { status: bad ? 'regression' : 'ok', job: job.id, rows_before: a.rowsBefore ?? '-', rows_after: a.rowsAfter ?? '-', would_change: a.wouldChange, dry_run: file, fp, skipped: skipped.length, failed: failed.length, blocked: blocks.length },
      code: bad ? 1 : 0,
    };
  }
  return noCard(failed.length ? 'failed' : 'ok', 0, failed.length ? ['no job to propose: every job left failed, is held, blocked or rejected on unchanged data'] : ['every unchecked job is rejected on unchanged data: nothing to propose']);
}
