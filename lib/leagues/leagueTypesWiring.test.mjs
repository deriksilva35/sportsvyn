// lib/leagues/leagueTypesWiring.test.mjs - league types part 2: the shape of migration 158, the create sheets'
// wiring, the owner-only settings URL, and the pre-158 degrade. Source-level, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('migration 158: the file shape (numbering, columns, checks, unique, idempotent, undo)', () => {
  const files = readdirSync(path.join(ROOT, 'migrations')).filter((f) => /^\d{3}_.*\.sql$/.test(f));
  const nums = files.map((f) => Number(f.slice(0, 3)));
  assert.equal(files.filter((f) => f.startsWith('158_')).length, 1, 'one 158');
  // 158 followed 157 when it was written. Later migrations (159 on) sit above it, so this no longer asks for the highest.
  assert.ok(nums.includes(157) && nums.filter((n) => n === 158).length === 1, '158 follows 157, once');
  assert.ok(files.includes('157_league_scope.sql'));
  const sql = read('migrations/158_league_invites.sql');
  const code = sql.replace(/--.*$/gm, '');
  assert.match(code, /ADD COLUMN IF NOT EXISTS run_back_of integer REFERENCES player_leagues\(id\) ON DELETE SET NULL/);
  assert.match(code, /CREATE TABLE IF NOT EXISTS league_invites/);
  assert.match(code, /league_id\s+integer NOT NULL REFERENCES player_leagues\(id\) ON DELETE CASCADE/);
  assert.match(code, /user_id\s+integer NOT NULL REFERENCES users\(id\) ON DELETE CASCADE/);
  assert.match(code, /kind\s+text NOT NULL CHECK \(kind IN \('run_back', 'nudge'\)\)/);
  assert.match(code, /status\s+text NOT NULL DEFAULT 'sent' CHECK \(status IN \('sent', 'joined', 'declined', 'expired'\)\)/);
  assert.match(code, /created_at\s+timestamptz NOT NULL DEFAULT now\(\)/);
  assert.match(code, /UNIQUE \(league_id, user_id, kind\)/);
  for (const extra of ['invited_by', 'game_type', 'sport', 'expires_at', 'updated_at']) assert.match(code, new RegExp(`\\b${extra}\\b`));
  assert.match(sql, /UNDO:[\s\S]*DROP TABLE IF EXISTS league_invites[\s\S]*DROP COLUMN IF EXISTS run_back_of/);
  assert.doesNotMatch(code, /\bBEGIN\b|\bCOMMIT\b/i, 'runs inside the ledger\'s own transaction');
  assert.doesNotMatch(code, /CREATE TABLE(?! IF NOT EXISTS)|ADD COLUMN(?! IF NOT EXISTS)/i, 'idempotent');
});

test('both create sheets send the scope, defaulting to just this game', () => {
  const sheet = read('components/run/cfp/CfpLeagueActions.js');
  assert.match(sheet, /useState\('league'\)/);
  assert.match(sheet, /createRunLeagueAction\(sport, v\.name, scope\)/);
  assert.match(sheet, /type="radio"/);
  assert.match(sheet, /scopeOptions\(/);
  const form = read('components/leagues/CreateLeagueForm.js');
  assert.match(form, /useState\('league'\)/);
  assert.match(form, /fd\.set\('scope', scope\)/);
  assert.match(form, /scopeOptions\(/);
  assert.match(read('app/actions/runLeague.js'), /createRunLeagueAction\(sport, name, scope = 'league'\)[\s\S]*\{ scope \}/);
  assert.match(read('app/actions/leagues.js'), /formData\.get\('scope'\)/);
});

test('the settings URL is the owner\'s: notFound() for anyone else, and the switch action re-checks the owner', () => {
  const page = strip(read('app/leagues/[id]/settings/page.js'));
  assert.match(page, /leagueForOwnerSettings\(/);
  assert.match(page, /if \(!lg\) notFound\(\)/);
  assert.doesNotMatch(page, /redirect\(/, 'a non-owner is not bounced somewhere that reveals the league');
  const lib = strip(read('lib/leagues/scopeSwitch.js'));
  assert.match(lib, /UPDATE player_leagues SET scope[\s\S]*owner_id = \$\{uid\}/);
  assert.match(lib, /m\.user_id = \$\{uid\}[\s\S]*l\.owner_id = \$\{uid\}/, 'the settings read is member AND owner');
  assert.match(strip(read('app/actions/leagueTypes.js')), /setLeagueScope\(userId,/);
});

test('PRE-158: every league_invites / run_back_of statement sits inside tolerateGap or refuseOnGap, and the pages catch', () => {
  const src = strip(read('lib/leagues/leagueInvites.js'));
  const re = /sql`[^`]*(?:league_invites|run_back_of)[^`]*`/g;
  let m; let n = 0;
  while ((m = re.exec(src))) {
    n += 1;
    const before = src.slice(Math.max(0, m.index - 1400), m.index);
    // the nearest wrapper opening before this statement must be a gap-tolerant one
    const lastTol = Math.max(before.lastIndexOf('tolerateGap('), before.lastIndexOf('refuseOnGap('));
    assert.ok(lastTol >= 0, `an unguarded 158 statement: ${m[0].slice(0, 90)}`);
  }
  assert.ok(n >= 6, `found the 158 statements (${n})`);
  // the pages: a throw is logged and becomes "no cards", never a 500
  assert.match(read('app/games/page.js'), /invitesFor\(Number\(userId\), \{ tz \}\)\.catch\(pageCatch\(.*\[\]\)\)/);
  assert.match(read('app/leagues/[id]/page.js'), /invitesFor\(uid, \{ oldLeagueId: league\.id, tz \}\)\.catch\(pageCatch\(.*\[\]\)\)/);
  assert.match(read('app/leagues/[id]/page.js'), /runBackOffer\(uid, league, \{ scope \}\)\.catch\(pageCatch\(/);
  // and the write path refuses with a sentence
  assert.match(src, /refuseOnGap\(async \(\) => \{ await sql`SELECT 1 FROM league_invites LIMIT 0`/);
});

test('Play shows the invite cards first inside <main>, and no board calls the invite table', () => {
  assert.match(read('components/games/LobbyMain.js'), /\{top\}/);
  // 15 Dec: with no invite cards, the top slot is "Got a league code?" (signed in, in no leagues - the gate decides).
  assert.match(read('app/games/page.js'), /top=\{cards\.length \? <LeagueInviteCards cards=\{cards\} skin="lg" \/> : <GotLeagueCodeGate userId=\{userId\} \/>\}/);
  for (const f of ['lib/leagues/boardScope.js', 'lib/leagues/scope.js']) assert.doesNotMatch(read(f), /league_invites/);
});
