// crew/lib/crewStandalone.test.mjs - crew/ IS INSTALLED ON ITS OWN (CrewOS ops review of #129, 2 Dec 2026).
//
// CrewOS copies crew/bin and crew/lib to ~/crew/{bin,lib} on the crew host; nothing else of this repo is there. So:
//   1. THE GUARD: no crew/ runtime file imports anything outside crew/ (no ../../lib, no npm package) - only
//      node: builtins and files under crew/. Test files are not installed-and-run code; the few that pin a crew
//      copy to the app's own function (the parity pins) are named in TEST_PARITY below, so a new one is a
//      deliberate, reviewed line rather than a slip.
//   2. THE PROOF: crew/bin/cfp-status runs to its SUMMARY with ONLY {bin,lib} copied into a temp ~/crew. The
//      database is a stubbed fetch (a preload outside crew/), so the run is real end to end - every import,
//      the three SELECTs, the missed list capped at 20 - with no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, mkdtempSync, cpSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CREW = path.resolve(import.meta.dirname, '..');
const isTest = (f) => /\.test\.mjs$/.test(f);

// The test files allowed to reach outside crew/, and why. Never runtime code.
const TEST_PARITY = new Set([
  'lib/cfpLocks.test.mjs',             // the lock rule vs lib/run/rules.js + lib/mlb/kickoffTbd.js
  'lib/cfpStatus.test.mjs',            // pprPoints vs lib/run/football.js footballLineScore
  'lib/lobbyProbe.test.mjs',           // the age cookie vs lib/auth/ageCookie.js
  'lib/gameWatch.test.mjs',            // stubPath + the crew_reader grants script
  'lib/providerHealthProbe.test.mjs',  // stubPath
  'lib/dispatchBoardState.test.mjs',   // stubPath
  'lib/projectYaml.test.mjs',          // js-yaml, to parse project.yaml
]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const isCode = (p) => /\.(mjs|js|cjs)$/.test(p) || (path.dirname(p) === path.join(CREW, 'bin') && readFileSync(p, 'utf8').startsWith('#!/usr/bin/env node'));
const SPEC = /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s+['"]([^'"]+)['"]|\brequire\(\s*['"]([^'"]+)['"]\s*\)/gm;
export function specifiers(src) { return [...src.matchAll(SPEC)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]); }
/** Why a specifier in `file` leaves crew/, or null. */
export function outside(file, spec) {
  if (spec.startsWith('node:')) return null;
  if (!spec.startsWith('.')) return `package ${spec}`;
  const to = path.resolve(path.dirname(file), spec);
  return to.startsWith(CREW + path.sep) ? null : path.relative(CREW, to);
}

test('the guard: no crew/ runtime file imports from outside crew/ (node: builtins and crew files only)', () => {
  const files = walk(CREW).filter(isCode);
  assert.ok(files.some((f) => f.endsWith(path.join('bin', 'cfp-status'))), 'the bin shims are walked');
  assert.ok(files.some((f) => f.endsWith('cfpStatus.mjs')), 'crew/lib is walked');
  const bad = [];
  for (const f of files) {
    const rel = path.relative(CREW, f);
    if (isTest(f) && TEST_PARITY.has(rel)) continue;
    for (const s of specifiers(readFileSync(f, 'utf8'))) { const why = outside(f, s); if (why) bad.push(`${rel} -> ${why}`); }
  }
  assert.deepEqual(bad, [], 'crew/ is installed on its own: these would not resolve on the crew host');
});

test('the guard sees what it guards against', () => {
  const f = path.join(CREW, 'lib', 'x.mjs');
  const q = "'";   // built, so this file's own source never carries the import it describes
  assert.deepEqual(specifiers(`import { a } from ${q}../../lib/run/footballAvailability.js${q};\nconst m = await import(${q}./y.mjs${q});\nimport ${q}js-yaml${q};`),
    ['../../lib/run/footballAvailability.js', './y.mjs', 'js-yaml']);
  assert.equal(outside(f, '../../lib/run/footballAvailability.js'), '../lib/run/footballAvailability.js');
  assert.equal(outside(f, '@neondatabase/serverless'), 'package @neondatabase/serverless');
  assert.equal(outside(f, './footballAvailability.mjs'), null);
  assert.equal(outside(f, 'node:fs'), null);
  for (const t of TEST_PARITY) assert.ok(statSync(path.join(CREW, t)).isFile(), `TEST_PARITY names a real file: ${t}`);
});

// ---- the proof: cfp-status from a bare ~/crew/{bin,lib} ----
const STUB = `
const day = (i) => new Date(Date.UTC(2026, 10, 28 - 7 * i, 20)).toISOString();
const players = Array.from({ length: 25 }, (_, k) => k + 1);
const missedRows = players.flatMap((pid) => Array.from({ length: 6 }, (_, i) => ({
  player_id: pid, full_name: 'Player ' + pid, position: 'WR', team_id: 1, abbr: 'MIA', match_id: 100 + i, kickoff_at: day(i),
  rec: i === 0 ? null : 3, rec_yds: i === 0 ? null : 10 * pid })));
globalThis.fetch = async (url, init) => {
  if (!String(url).endsWith('/sql')) throw new Error('no network in this test: ' + url);
  const q = JSON.parse(init.body).queries.at(-1).query;
  const rows = q.includes('LEFT JOIN LATERAL') ? missedRows
    : q.includes('AS contest_id') ? [{ which: 'open', contest_id: 1, match_id: 900, home_team_id: 1, away_team_id: 2, home: 'MIA', away: 'OSU' }]
    : q.includes('jsonb_agg(p.full_name)') ? [{ team_id: 1, abbr: 'MIA', name: 'Miami', school: 'Miami', players: [] }, { team_id: 2, abbr: 'OSU', name: 'Ohio State', school: 'Ohio State', players: [] }]
    : null;
  if (!rows) throw new Error('unexpected SQL');
  return new Response(JSON.stringify({ results: [{ rows: [] }, { rows: [] }, { rows }] }), { status: 200, headers: { 'content-type': 'application/json' } });
};
`;

test('crew/bin/cfp-status runs with ONLY ~/crew/{bin,lib} present (temp home, stubbed database, no network)', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'crew-standalone-'));
  try {
    const crew = path.join(home, 'crew');
    cpSync(path.join(CREW, 'bin'), path.join(crew, 'bin'), { recursive: true });
    cpSync(path.join(CREW, 'lib'), path.join(crew, 'lib'), { recursive: true });
    mkdirSync(path.join(crew, 'secrets'));
    writeFileSync(path.join(crew, 'secrets', 'crew-reader.env'), 'CREW_READER_URL=postgresql://crew_reader:not-a-real-pw@stub.neon.invalid/neondb\n');
    writeFileSync(path.join(crew, 'cfp-status.allowlist.json'), JSON.stringify({ urls: [] }));
    const stub = path.join(home, 'stub-fetch.mjs');   // OUTSIDE ~/crew: the harness, not the install
    writeFileSync(stub, STUB);
    assert.deepEqual(readdirSync(crew).sort(), ['bin', 'cfp-status.allowlist.json', 'lib', 'secrets']);

    const r = spawnSync(process.execPath, ['--import', stub, path.join(crew, 'bin', 'cfp-status')],
      { cwd: home, env: { HOME: home, PATH: process.env.PATH }, encoding: 'utf8', timeout: 30_000 });
    assert.equal(r.status, 0, `exit 0\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`);
    assert.doesNotMatch(r.stderr, /ERR_MODULE_NOT_FOUND|Cannot find/);
    const lines = r.stdout.trim().split('\n');
    assert.equal(lines.length, 4, r.stdout);
    assert.equal(lines[0], '[]');
    const missed = JSON.parse(lines[1].replace(/^missed: /, ''));
    assert.equal(missed.candidates, 25); assert.equal(missed.checked.length, 20); assert.equal(missed.skipped, 5);
    assert.deepEqual(missed.checked.slice(0, 2).map((m) => m.player), ['Player 25', 'Player 24']);   // highest PPR avg first
    assert.deepEqual(missed.next_skipped, ['Player 5 (MIA)', 'Player 4 (MIA)', 'Player 3 (MIA)', 'Player 2 (MIA)', 'Player 1 (MIA)']);
    const byMatch = JSON.parse(lines[2].replace(/^missed_by_match: /, ''));
    assert.deepEqual(Object.keys(byMatch), ['900']);
    assert.deepEqual(byMatch['900'].teams, ['MIA', 'OSU']);
    assert.equal(byMatch['900'].checked.length, 20);
    assert.equal(lines[3], 'SUMMARY cfp-status status=ok teams=2 urls=0 fetched=0 refused=0 failed=0 capped=0 excerpts=0 missed=25 missed_checked=20 hosts_checked=0/0 pages_fetched=0');
    assert.doesNotMatch(r.stdout, /not-a-real-pw/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
