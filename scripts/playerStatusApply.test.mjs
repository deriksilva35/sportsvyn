// scripts/playerStatusApply.test.mjs - the APPLY line runs as written from a fresh shell: the script
// loads .env.local itself (repo root, not cwd), env wins over the file, --dry-run writes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEnvFile, parseFlags, ENV_FILE } from './player-status-apply.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(REPO, 'scripts', 'player-status-apply.mjs');

test('loadEnvFile: fills missing keys, never overwrites, strips quotes, a missing file is 0', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'psa-env-'));
  try {
    const f = path.join(dir, '.env.local');
    writeFileSync(f, '# c\nA=1\nexport B="two words"\nC=\'3\'\nKEEP=file\nnot a line\n');
    const env = { KEEP: 'shell' };
    assert.equal(loadEnvFile(f, env), 3);
    assert.deepEqual(env, { KEEP: 'shell', A: '1', B: 'two words', C: '3' });
    assert.equal(loadEnvFile(path.join(dir, 'nope'), {}), 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the file is the repo root\'s .env.local, found from the script, not the cwd', () => {
  assert.equal(ENV_FILE, path.join(REPO, '.env.local'));
  const src = readFileSync(SCRIPT, 'utf8');
  assert.match(src, /if \(import\.meta\.url === `file:\/\/\$\{process\.argv\[1\]\}`\) \{\n  loadEnvFile\(\);/);
});

test('--dry-run is the one value-less flag', () => {
  assert.deepEqual(parseFlags(['--target', 'dev', '--dry-run', '--player', '7']), { target: 'dev', 'dry-run': true, player: '7' });
});

test('fresh shell, no DATABASE_URL in the environment, run from another cwd: it still finds its credentials', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--target', 'dev', '--sport', 'cfb', '--player', '1', '--status', 'Q',
    '--reason', 'fresh shell test', '--source', 'https://example.invalid/x', '--dry-run'],
  { cwd: tmpdir(), env: { PATH: process.env.PATH, HOME: process.env.HOME }, encoding: 'utf8', timeout: 60_000 });
  const hasFile = (() => { try { readFileSync(ENV_FILE); return true; } catch { return false; } })();
  if (!hasFile) { assert.match(r.stderr, /REFUSED: no DATABASE_URL/); return; } // CI without the file: refuses, safely
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^TARGET dev FINGERPRINT [0-9a-f]{12}$/m);
  assert.match(r.stdout, /^DRY RUN player 1 \S+ -> q \(no write, no push\)$/m);
  assert.ok(!/postgres(ql)?:\/\//.test(r.stdout + r.stderr), 'never prints a URL');
});
