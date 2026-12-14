// scripts/teamColoursFillDryRun.test.mjs - the Data Keeper's team-colours job, run the way the keeper
// runs it (dk-team-colours, 4 Dec 2026).
//
// The keeper (crew/lib/dataKeeper.mjs) spawns the queue's dry-run command with ONLY PATH, HOME,
// DATABASE_URL (read-only crew_reader) and CFBD_API_KEY when the crew host has a cfbd.token. The crew
// host has none, and the script used to die in lib/cfbd/client.js with a stack trace (exit 1), which
// stopped the whole nightly run. Pinned here:
//   - the queue's exact dry-run command with NO CFBD_API_KEY never calls CFBD, prints the SUMMARY lines
//     the keeper's parser reads, marks colourless CFB teams "not checked" and, if it marked any, exits 4
//     (SKIPPED) with a last `SKIPPED: not checked - ...` line - never 0, so a keeper never files a card on it;
//   - a real problem exits 1 with ONE plain line `team-colours-fill: ERROR ...` and no stack trace;
//   - --apply with no key is refused before anything is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseQueue, dryRunArgv, assess } from '../crew/lib/dataKeeper.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const job = parseQueue(readFileSync(path.join(ROOT, 'docs', 'crew', 'data-queue.md'), 'utf8')).find((j) => j.fields.parser === 'team-colours-fill');

/** Run like the keeper: a bare env, no CFBD key unless given. */
function run(argv, extra = {}) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_NO_WARNINGS: '1', ...extra };
  return spawnSync(process.execPath, argv, { cwd: ROOT, env, encoding: 'utf8', timeout: 120_000 });
}
const errLines = (r) => r.stderr.split('\n').filter(Boolean);

test('the queue has the team-colours job and its dry-run command is the bare script', () => {
  assert.ok(job, 'a team-colours-fill job is in data-queue.md');
  assert.deepEqual(dryRunArgv(job.fields['dry-run']), ['scripts/team-colours-fill.mjs']);
});

test('the keeper\'s dry run with NO CFBD_API_KEY calls no CFBD, exits 4 when anything is not checked (else 0), and the keeper can parse it', { skip: !process.env.DATABASE_URL && 'no DATABASE_URL' }, () => {
  const r = run(dryRunArgv(job.fields['dry-run']), { DATABASE_URL: process.env.DATABASE_URL });
  const unchecked = r.stdout.split('\n').filter((l) => /^\s+UNFILLED\s+cfb\s.*not checked - CFBD_API_KEY is not set/.test(l));
  assert.equal(r.status, unchecked.length ? 4 : 0, `exit 4 iff something is not checked\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`);
  if (unchecked.length) assert.match(r.stdout.trim().split('\n').at(-1), new RegExp(`^SKIPPED: not checked - CFBD_API_KEY is not set \\(${unchecked.length} colourless`));
  assert.equal(r.stderr.trim(), '', 'nothing on stderr');
  assert.match(r.stdout, /WRITES\s+NO - dry run/);
  assert.doesNotMatch(r.stdout, /CFBD \/teams\?year=/, 'CFBD was not called');
  for (const l of r.stdout.split('\n').filter((x) => /^\s+UNFILLED\s+cfb\s/.test(x) && /CFBD placeholder/.test(x))) assert.fail(`a CFBD reason without CFBD: ${l}`);
  const a = assess(job, r.stdout);   // throws if the SUMMARY lines are missing
  assert.equal(typeof a.wouldChange, 'number');
  assert.match(r.stdout, /^\s+cfb\s+none \d+ -> \d+/m);
  assert.match(r.stdout, /^\s+epl\s+none \d+ -> \d+/m);
});

test('a real problem is ONE plain line on stderr and exit 1, never a stack trace', () => {
  const cases = [
    [[], {}, /^team-colours-fill: ERROR DATABASE_URL is not set$/],
    [['--only=nba'], { DATABASE_URL: 'postgresql://u:p@db.invalid/x' }, /^team-colours-fill: ERROR --only must be cfb or epl, got nba$/],
    [['--apply'], { DATABASE_URL: 'postgresql://u:p@db.invalid/x' }, /^team-colours-fill: ERROR CFBD_API_KEY is not set: --apply needs it/],
    [[], { DATABASE_URL: 'postgresql://u:not-a-real-pw@db.invalid/x' }, /^team-colours-fill: ERROR /],
  ];
  for (const [args, env, re] of cases) {
    const r = run(['scripts/team-colours-fill.mjs', ...args], env);
    assert.equal(r.status, 1, `${args.join(' ')}: exit 1\n${r.stderr}`);
    assert.equal(errLines(r).length, 1, `${args.join(' ')}: one stderr line\n${r.stderr}`);
    assert.match(errLines(r)[0], re);
    assert.doesNotMatch(r.stderr, /\n\s+at |not-a-real-pw/, 'no stack, no password');
  }
});

test('--apply with no CFBD key is refused before the database is touched (no banner printed)', () => {
  const r = run(['scripts/team-colours-fill.mjs', '--apply'], { DATABASE_URL: 'postgresql://u:p@db.invalid/x' });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
});
