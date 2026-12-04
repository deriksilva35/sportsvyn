// crew/lib/dataKeeperFailures.test.mjs - a failing job is skipped, not a setup error (dk-skip-failed-job,
// Derik's ruling 4 Dec 2026, after run e444c33d stopped the night with exit 2 on the team-colours job).
//
// The four paths, each through runCli exactly as crew/bin/data-keeper runs it, on a throwaway repo:
//   1. a job's dry run exits non-zero: `failed:` + `  error:` lines, the job stays unticked, the NEXT job
//      is proposed (exit 0, failed=1);
//   2. setup failures still stop the run with exit 2 (no reader URL; a job script missing from the checkout);
//   3. two job failures in a row: exit 3, status=stopped, both named, the third job never runs;
//   4. the same job failing 3 nights running: BLOCK line; the 4th night it is held (not run) until the
//      queue's `blocked:` line lands; with the line it is skipped without running.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runCli } from './common.mjs';
import * as keeper from './dataKeeper.mjs';

const tmp = (p) => mkdtempSync(path.join(tmpdir(), `crew-dkf-${p}-`));
const OK_OUT = [
  '  FILL  cfb  Team A',
  'SUMMARY (dry run, fingerprint abc)',
  '  cfb  none 1 -> 0   primary-only/half 0 -> 0   fill 1   unfilled 0',
  '  epl  none 0 -> 0   primary-only/half 0 -> 0   fill 0   unfilled 0',
].join('\n');
const FAIL_OUT = [
  '(node:4242) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///x/lib/cfbd/client.js is not specified',
  'file:///x/lib/cfbd/client.js:116',
  "  if (!key) throw new Error('CFBD_API_KEY missing in env');",
  'Error: CFBD_API_KEY missing in env',
  '    at cfbdFetch (file:///x/lib/cfbd/client.js:116:19)',
  'Node.js v22.23.1',
].join('\n');

const job = (title, script, extra = '') => `- [ ] **${title}**
  - dry-run: \`node scripts/${script}\`
  - apply: \`node scripts/${script} --apply\`
  - parser: team-colours-fill
  - sample: \`^\\s+(FILL|UNFILLED)\\s\`
${extra}`;

/** scripts: name -> { out, exit }. Each writes ran-<name>.txt when it runs. */
function repo(queue, scripts) {
  const root = tmp('repo');
  mkdirSync(path.join(root, 'docs', 'crew'), { recursive: true });
  mkdirSync(path.join(root, 'scripts'), { recursive: true });
  writeFileSync(path.join(root, 'docs', 'crew', 'data-queue.md'), `# queue\n\n${queue.join('\n')}`);
  for (const [name, { out, exit }] of Object.entries(scripts)) {
    writeFileSync(path.join(root, 'scripts', name),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(new URL('./ran-${name}.txt', import.meta.url), '1');\nconsole.log(${JSON.stringify(out)});\nprocess.exit(${exit});\n`);
  }
  const secrets = tmp('sec'); const data = tmp('data');
  writeFileSync(path.join(secrets, 'crew-reader.env'), 'CREW_READER_URL=postgres://crew_reader:FAKEPW_dkf123@127.0.0.1:1/db\n');
  const pin = pinCheckout(root);
  return { root, secrets, data, pin, ran: (n) => existsSync(path.join(root, 'scripts', `ran-${n}.txt`)), reset: (n) => rmSync(path.join(root, 'scripts', `ran-${n}.txt`), { force: true }),
    env: (today = '2026-12-04') => ({ CREW_REPO: root, ...pin, CREW_SECRETS_DIR: secrets, CREW_DATA_DIR: data, CREW_TODAY: today, PATH: process.env.PATH, HOME: process.env.HOME }) };
}
/** The pinned keeper checkout (dk-keeper-pin): commit the fixture repo and pin its HEAD. */
function pinCheckout(root) {
  const git = (...a) => spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { encoding: 'utf8' });
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '--no-verify', '-m', 'pin');
  const sha = git('rev-parse', 'HEAD').stdout.trim();
  assert.match(sha, /^[0-9a-f]{40}$/, 'fixture commit');
  const pin = path.join(mkdtempSync(path.join(tmpdir(), 'crew-pin-')), 'keeper.pin');
  writeFileSync(pin, `${sha}\n`);
  return { CREW_KEEPER_REPO: root, CREW_KEEPER_PIN: pin };
}
async function keep(env) {
  const out = []; let code;
  await runCli('data-keeper', keeper.main, { argv: [], env, out: (s) => out.push(s), exit: (n) => { code = n; }, deadlineMs: null });
  return { out, code, text: out.join('\n'), last: out.at(-1) };
}
const FAIL = { out: FAIL_OUT, exit: 1 };
const OK = { out: OK_OUT, exit: 0 };

test('1. a failing job is recorded and skipped; the next job is proposed (exit 0, failed=1)', async () => {
  const f = repo([job('team-colours recheck', 'colours.mjs'), job('next job', 'next.mjs')], { 'colours.mjs': FAIL, 'next.mjs': OK });
  const r = await keep(f.env());
  assert.equal(r.code, 0, r.text);
  assert.match(r.last, /^SUMMARY data-keeper status=ok job=next-job .* skipped=0 failed=1 blocked=0$/);
  const i = r.out.findIndex((l) => l.startsWith('failed: team-colours recheck exit=1 log='));
  assert.ok(i >= 0, r.text);
  assert.equal(r.out[i + 1], '  error: Error: CFBD_API_KEY missing in env', 'the first error line, node noise and the stack dropped');
  assert.ok(!r.out.some((l) => /^\s+error: .*(at cfbdFetch|MODULE_TYPELESS|Node\.js v)/.test(l)), r.text);
  const log = r.out[i].split('log=')[1];
  assert.equal(log, path.join(f.data, '2026-12-04-team-colours-recheck.txt'));
  assert.match(readFileSync(log, 'utf8'), /^# team-colours recheck\n# dry run: node scripts\/colours\.mjs\n# exit: 1\n/);
  assert.equal(r.out.at(-2), 'APPLY: node scripts/next.mjs --apply');
  assert.ok(!r.text.includes('FAKEPW_dkf123'));
  assert.deepEqual(keeper.errorLines('a\nb\nc\nd'), ['b', 'c', 'd'], 'no error word: the last lines');
});

test('1b. the only job fails: no card, status=failed, exit 0 (the SOUL files the job ticket)', async () => {
  const f = repo([job('team-colours recheck', 'colours.mjs')], { 'colours.mjs': FAIL });
  const r = await keep(f.env());
  assert.equal(r.code, 0, r.text);
  assert.match(r.last, /^SUMMARY data-keeper status=failed job=- rows_before=- rows_after=- would_change=- dry_run=- fp=- skipped=0 failed=1 blocked=0$/);
  assert.ok(!r.out.some((l) => l.startsWith('APPLY: ')));
});

test('2. setup failures still stop the run with exit 2', async () => {
  const f = repo([job('team-colours recheck', 'colours.mjs')], { 'colours.mjs': OK });
  rmSync(path.join(f.secrets, 'crew-reader.env'));
  const r = await keep(f.env());
  assert.equal(r.code, 2);
  assert.equal(r.last, 'SUMMARY data-keeper status=error reason=auth:crew-reader.env');
  assert.ok(!f.ran('colours.mjs'));

  const h = repo([job('no totals', 'odd.mjs')], { 'odd.mjs': { out: 'nothing a parser knows', exit: 0 } });
  const r3 = await keep(h.env());
  assert.equal(r3.code, 2);
  assert.equal(r3.last, 'SUMMARY data-keeper status=error reason=not_found:dry-run-totals');
});

test('3. two job failures in a row: exit 3, status=stopped, both named, the third job never runs', async () => {
  const f = repo([job('first', 'a.mjs'), job('second', 'b.mjs'), job('third', 'c.mjs')], { 'a.mjs': FAIL, 'b.mjs': { out: 'Error: boom', exit: 2 }, 'c.mjs': OK });
  const r = await keep(f.env());
  assert.equal(r.code, 3, r.text);
  assert.match(r.last, /^SUMMARY data-keeper status=stopped job=- .* failed=2 blocked=0$/);
  assert.ok(r.out.includes('stopped: two jobs failed in a row (first; second)'), r.text);
  assert.ok(r.out.some((l) => l.startsWith('failed: first exit=1 ')));
  assert.ok(r.out.some((l) => l.startsWith('failed: second exit=2 ')));
  assert.ok(!f.ran('c.mjs'));

  // not in a row: a job that runs cleanly in between resets the count
  const g = repo([job('first', 'a.mjs'), job('second', 'b.mjs', `  - rejected: 2026-12-01 fp=${keeper.fingerprint({ fields: { parser: 'team-colours-fill', 'dry-run': 'node scripts/b.mjs' } }, OK_OUT)}\n`), job('third', 'c.mjs'), job('fourth', 'd.mjs')],
    { 'a.mjs': FAIL, 'b.mjs': OK, 'c.mjs': FAIL, 'd.mjs': OK });
  const r2 = await keep(g.env());
  assert.equal(r2.code, 0, r2.text);
  assert.match(r2.last, /status=ok job=fourth .* skipped=1 failed=2 blocked=0$/);
});

test('4. the same job failing 3 nights running: BLOCK; night 4 held (not run); with the blocked: line, skipped unrun', async () => {
  const q = (extra = '') => [job('team-colours recheck', 'colours.mjs', extra), job('next job', 'next.mjs')];
  const f = repo(q(), { 'colours.mjs': FAIL, 'next.mjs': OK });
  for (const d of ['2026-12-02', '2026-12-03']) {
    const r = await keep(f.env(d));
    assert.match(r.last, /failed=1 blocked=0$/, `${d}: not yet\n${r.text}`);
  }
  const r3 = await keep(f.env('2026-12-04'));
  assert.equal(r3.code, 0, r3.text);
  assert.match(r3.last, /status=ok job=next-job .* failed=1 blocked=1$/);
  assert.ok(r3.out.includes('BLOCK: team-colours recheck failed 3 nights running (2026-12-02, 2026-12-03, 2026-12-04): Derik\'s session writes "  - blocked: 2026-12-04 failed 3 nights (exit 1)" under it in docs/crew/data-queue.md'), r3.text);

  f.reset('colours.mjs');
  const r4 = await keep(f.env('2026-12-05'));
  assert.equal(r4.code, 0, r4.text);
  assert.ok(!f.ran('colours.mjs'), 'held: not retried');
  assert.match(r4.last, /status=ok job=next-job .* skipped=1 failed=0 blocked=1$/);
  assert.ok(r4.out.includes('skipped: team-colours recheck (held: failed 3 nights running, not run)'), r4.text);
  assert.match(readFileSync(path.join(f.data, '2026-12-05-team-colours-recheck.txt'), 'utf8'), /# exit: held/);

  // Derik's session writes the line: skipped without running, no new file, no BLOCK
  writeFileSync(path.join(f.root, 'docs', 'crew', 'data-queue.md'), `# queue\n\n${q('  - blocked: 2026-12-04 failed 3 nights (exit 1)\n').join('\n')}`);
  const r5 = await keep(f.env('2026-12-06'));
  assert.ok(!f.ran('colours.mjs'));
  assert.ok(!existsSync(path.join(f.data, '2026-12-06-team-colours-recheck.txt')));
  assert.match(r5.last, /status=ok job=next-job .* skipped=1 failed=0 blocked=0$/);
  assert.ok(r5.out.includes('skipped: team-colours recheck (blocked 2026-12-04)'), r5.text);
  assert.deepEqual(keeper.blockedOf({ fields: { blocked: '2026-12-04 failed 3 nights (exit 1)' } }), { date: '2026-12-04', note: 'failed 3 nights (exit 1)' });

  // the line is removed (cleared) a day later: the streak is broken by the blocked day, so it runs again
  writeFileSync(path.join(f.root, 'docs', 'crew', 'data-queue.md'), `# queue\n\n${q().join('\n')}`);
  const r6 = await keep(f.env('2026-12-08'));
  assert.ok(f.ran('colours.mjs'), 'cleared: retried');
  assert.match(r6.last, /failed=1 blocked=0$/, r6.text);
});

test('Data Keeper SOUL v1.5.5 carries the skip-and-carry-on and pinned-checkout rules', () => {
  const soul = readFileSync(new URL('../agents/data-keeper/SOUL.md', import.meta.url), 'utf8');
  assert.match(soul.split('\n')[0], /^# Data Keeper \(SPORTSVŶN\) · v1\.5\.5 · /);
  assert.doesNotMatch(soul, /v1\.5\.[34]\b/);
  for (const must of ['3f. PINNED CHECKOUT', 'not_found:keeper-pin', 'not_found:keeper-checkout', 'not in pinned sha', '3e. SKIPPED IS NOT DONE', '3b. A FAILED JOB IS NOT A SETUP ERROR', '3c. BLOCKED', 'exit 3', '`failed:', '`BLOCK:', 'failed=', 'blocked=', 'PLAINLY']) assert.ok(soul.includes(must), must);
  assert.doesNotMatch(soul, /only if the script exits 1 .* or 2/);
});

test('5. NOT CHECKED is skipped: no card, unticked, counts toward neither the 2-in-a-row stop nor the 3-night BLOCK', async () => {
  const SKIP4 = { out: `${OK_OUT}\n  UNFILLED  cfb  Campbell  id=1 key=2097  not checked - CFBD_API_KEY is not set\nSKIPPED: not checked - CFBD_API_KEY is not set (1 colourless CFB team(s) not checked)`, exit: 4 };
  const SKIP0 = { out: `${OK_OUT}\n  UNFILLED  cfb  Campbell  id=1 key=2097  not checked - CFBD_API_KEY is not set`, exit: 0 };
  // fail, skip(4), fail: NOT two in a row - the skip neither counts nor is a clean run; then the 4th job is the card
  const f = repo([job('first', 'a.mjs'), job('team-colours recheck', 'colours.mjs'), job('third', 'c.mjs'), job('fourth', 'd.mjs')],
    { 'a.mjs': FAIL, 'colours.mjs': SKIP4, 'c.mjs': OK, 'd.mjs': OK });
  const r = await keep(f.env());
  assert.equal(r.code, 0, r.text);
  assert.match(r.last, /status=ok job=third .* skipped=1 failed=1 blocked=0$/);
  assert.ok(r.out.includes('skipped: team-colours recheck (not checked - CFBD_API_KEY is not set (1 colourless CFB team(s) not checked))'), r.text);
  assert.ok(!r.out.some((l) => l.startsWith('failed: team-colours')), 'a skip is not a failure');
  assert.equal(r.out.at(-2), 'APPLY: node scripts/c.mjs --apply', 'never the skipped job\'s apply');
  assert.match(readFileSync(path.join(f.data, '2026-12-04-team-colours-recheck.txt'), 'utf8'), /^# exit: 4\n# skipped: not checked/m);

  const g = repo([job('first', 'a.mjs'), job('team-colours recheck', 'colours.mjs'), job('third', 'c.mjs')], { 'a.mjs': FAIL, 'colours.mjs': SKIP0, 'c.mjs': FAIL });
  const r2 = await keep(g.env());
  assert.equal(r2.code, 3, 'fail, skip, fail = still two failures in a row: the skip does not reset the count');
  assert.ok(r2.out.includes('skipped: team-colours recheck (not checked - CFBD_API_KEY is not set)'), r2.text);

  // only job, exit 0 with a "not checked" line: no card at all
  const h = repo([job('team-colours recheck', 'colours.mjs')], { 'colours.mjs': SKIP0 });
  const r3 = await keep(h.env());
  assert.equal(r3.code, 0);
  assert.match(r3.last, /^SUMMARY data-keeper status=ok job=- .* skipped=1 failed=0 blocked=0$/);
  assert.ok(!r3.out.some((l) => l.startsWith('APPLY: ')));

  // BLOCK: fail, fail, SKIPPED, fail - the skipped night breaks the streak, so no BLOCK on night 4
  const b = repo([job('team-colours recheck', 'colours.mjs')], { 'colours.mjs': FAIL });
  const night = async (d, s) => { writeFileSync(path.join(b.root, 'scripts', 'colours.mjs'), `console.log(${JSON.stringify(s.out)});\nprocess.exit(${s.exit});\n`); return keep(b.env(d)); };
  await night('2026-12-01', FAIL); await night('2026-12-02', FAIL);
  assert.match((await night('2026-12-03', SKIP4)).last, /skipped=1 failed=0 blocked=0$/);
  assert.match((await night('2026-12-04', FAIL)).last, /failed=1 blocked=0$/, 'streak restarted after the skipped night');
  assert.deepEqual(keeper.failStreak(b.data, 'team-colours-recheck', '2026-12-04'), ['2026-12-04']);
  assert.equal(keeper.skipReasonOf(0, OK_OUT), null);
  assert.equal(keeper.skipReasonOf(1, 'x not checked'), null, 'a failure stays a failure');
});

// ---- dk-keeper-pin (Derik's ruling 4 Dec 2026): scripts run ONLY from the pinned keeper checkout ----------
// The queue is read from CREW_REPO (sportsvyn-main, tracks main); scripts from CREW_KEEPER_REPO, which must
// be at the sha in CREW_KEEPER_PIN. Mismatch / no pin = SETUP failure (exit 2), never warn-and-run.

test('6a. pin matches: the job runs from the KEEPER checkout, not from the queue checkout', async () => {
  const keeperRepo = repo([], { 'colours.mjs': OK });
  const queue = repo([job('team-colours recheck', 'colours.mjs')], {});   // the queue checkout has no scripts at all
  const r = await keep({ ...queue.env(), ...keeperRepo.pin });
  assert.equal(r.code, 0, r.text);
  assert.match(r.last, /^SUMMARY data-keeper status=ok job=team-colours-recheck .* skipped=0 failed=0 blocked=0$/);
  assert.ok(keeperRepo.ran('colours.mjs'), 'ran from the pinned checkout');
});

test('6b. HEAD != pin: exit 2 reason=not_found:keeper-pin, no job runs, the line names both shas', async () => {
  const f = repo([job('team-colours recheck', 'colours.mjs')], { 'colours.mjs': OK });
  writeFileSync(f.pin.CREW_KEEPER_PIN, `${'a'.repeat(40)}\n`);
  const r = await keep(f.env());
  assert.equal(r.code, 2, r.text);
  assert.equal(r.last, 'SUMMARY data-keeper status=error reason=not_found:keeper-pin');
  assert.match(r.text, /^data-keeper: error: keeper checkout is at [0-9a-f]{12}, pinned aaaaaaaaaaaa: pin mismatch, nothing runs$/m);
  assert.ok(!f.ran('colours.mjs'), 'nothing unreviewed runs');
  assert.equal(existsSync(path.join(f.data, '2026-12-04-team-colours-recheck.txt')), false);
});

test('6c. pin missing, unreadable or not a sha, or no keeper checkout: exit 2, no job runs', async () => {
  const f = repo([job('team-colours recheck', 'colours.mjs')], { 'colours.mjs': OK });
  for (const [why, env, reason] of [
    ['missing pin', { ...f.env(), CREW_KEEPER_PIN: path.join(f.data, 'no-such.pin') }, 'not_found:keeper-pin'],
    ['pin is a directory', { ...f.env(), CREW_KEEPER_PIN: f.data }, 'not_found:keeper-pin'],
    ['pin is not a sha', (() => { writeFileSync(path.join(f.data, 'bad.pin'), 'main\n'); return { ...f.env(), CREW_KEEPER_PIN: path.join(f.data, 'bad.pin') }; })(), 'not_found:keeper-pin'],
    ['no keeper checkout', { ...f.env(), CREW_KEEPER_REPO: path.join(f.data, 'no-such-checkout') }, 'not_found:keeper-checkout'],
  ]) {
    const r = await keep(env);
    assert.equal(r.code, 2, `${why}: ${r.text}`);
    assert.equal(r.last, `SUMMARY data-keeper status=error reason=${reason}`, why);
    assert.ok(!f.ran('colours.mjs'), why);
  }
});

test('6d. a script not in the pinned sha is SKIPPED (not failed, not counted); the next job is proposed', async () => {
  const f = repo([job('new job', 'new.mjs'), job('next job', 'next.mjs')], { 'next.mjs': OK });
  const r = await keep(f.env());
  assert.equal(r.code, 0, r.text);
  assert.ok(r.out.includes('skipped: new job (not in pinned sha: scripts/new.mjs)'), r.text);
  assert.match(r.last, /^SUMMARY data-keeper status=ok job=next-job .* skipped=1 failed=0 blocked=0$/);
  assert.match(readFileSync(path.join(f.data, '2026-12-04-new-job.txt'), 'utf8'), /\n# exit: 4\n# skipped: not in pinned sha: scripts\/new\.mjs\n/);

  // between two failures it does not make "two in a row": FAIL, not-in-pin, OK -> the OK job is proposed
  const g = repo([job('first', 'a.mjs'), job('new job', 'new.mjs'), job('third', 'c.mjs')], { 'a.mjs': FAIL, 'c.mjs': OK });
  const r2 = await keep(g.env());
  assert.equal(r2.code, 0, r2.text);
  assert.match(r2.last, /^SUMMARY data-keeper status=ok job=third .* skipped=1 failed=1 blocked=0$/);

  // and a not-in-pin night breaks a failure streak, like any skip: no BLOCK after fail, fail, not-in-pin
  assert.equal(keeper.failStreak(g.data, 'new-job', '2026-12-04').length, 0);
});
