// lib/leagues/scope.test.mjs - LEAGUE vs CREW: who shows on which board (pure), and the
// shape of migration 157. No database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { leagueScope, boardLeagues, chipLabel, isCrew, settingsSections, memberLabel, RUN_CFP_SETTINGS_LINE } from './scope.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const L = (id, scope, ...rows) => ({ id, name: `L${id}`, scope, gameRows: rows.map(([game_type, sport]) => ({ game_type, sport })) });
const ids = (xs) => xs.map((l) => l.id);

const runNfl = L(1, 'league', ['run', 'nfl']);
const runCfb = L(2, 'league', ['run', 'cfb']);
const multi = L(3, 'league', ['pickem', 'cfb'], ['pickem', 'nfl'], ['weekly', 'nfl']);
const crew = L(4, 'crew', ['daily', 'all']);
const nullDaily = L(5, null, ['daily', 'all']);
const nullRun = L(6, null, ['run', 'mlb']);
const ALL = [runNfl, runCfb, multi, crew, nullDaily, nullRun];

test('a CREW shows on every board', () => {
  for (const [g, s] of [['run', 'cfb'], ['run', 'nfl'], ['run', 'mlb'], ['pickem', 'nfl'], ['weekly', 'nfl'], ['draft', 'nfl'], ['october', 'mlb'], ['daily', 'all'], ['epl_weekly_5', 'epl']]) {
    assert.ok(ids(boardLeagues(ALL, g, s)).includes(4), `crew on ${g}:${s}`);
  }
});

test('a LEAGUE shows only on the boards of its own game: run:nfl on (run, nfl) and nowhere else', () => {
  assert.deepEqual(ids(boardLeagues([runNfl], 'run', 'nfl')), [1]);
  for (const [g, s] of [['run', 'cfb'], ['run', 'mlb'], ['pickem', 'nfl'], ['weekly', 'nfl'], ['october', 'mlb'], ['daily', 'all']]) {
    assert.deepEqual(boardLeagues([runNfl], g, s), [], `not on ${g}:${s}`);
  }
});

test('a CFP-only member: the CFP board lists the CFB Run league and not the NFL one', () => {
  const mine = [runCfb, runNfl];
  assert.deepEqual(ids(boardLeagues(mine, 'run', 'cfb')), [2]);
});

test('a multi-game league shows on each of its own games, and not on the others', () => {
  assert.deepEqual(ids(boardLeagues([multi], 'pickem', 'cfb')), [3]);
  assert.deepEqual(ids(boardLeagues([multi], 'pickem', 'nfl')), [3]);
  assert.deepEqual(ids(boardLeagues([multi], 'weekly', 'nfl')), [3]);
  assert.deepEqual(boardLeagues([multi], 'draft', 'nfl'), []);
  assert.deepEqual(boardLeagues([multi], 'pickem', 'nba'), [], 'Pick\'em of another sport');
});

test('a NULL scope (migration 157 not applied yet) resolves from the games: daily is a crew, the rest a league', () => {
  assert.equal(leagueScope(nullDaily), 'crew');
  assert.equal(leagueScope(nullRun), 'league');
  assert.equal(leagueScope({ id: 9, scope: null, games: ['daily'] }), 'crew', 'the key-only shape resolves too');
  assert.equal(leagueScope({ id: 9 }), 'league');
  assert.equal(leagueScope(L(7, 'league', ['daily', 'all'])), 'league', 'a stored scope is believed over the games');
  assert.deepEqual(ids(boardLeagues([nullDaily, nullRun], 'run', 'nfl')), [5], 'the null-scope daily league is on every board');
});

test('the chip names a crew, and only a crew', () => {
  assert.equal(chipLabel({ ...crew, name: 'Silva Family' }), 'Silva Family · Crew');
  assert.equal(chipLabel({ ...runNfl, name: 'Office' }), 'Office');
  assert.equal(isCrew(nullDaily), true);
});

test('migration 157: scope column, named check, idempotent, daily backfill, header with rollback', () => {
  const f = readdirSync(path.join(REPO, 'migrations')).find((n) => /^157_league_scope\.sql$/.test(n));
  assert.ok(f, '157_league_scope.sql exists');
  const sqlText = readFileSync(path.join(REPO, 'migrations', f), 'utf8');
  assert.match(sqlText, /ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'league'/);
  assert.match(sqlText, /CONSTRAINT player_leagues_scope_check CHECK \(scope IN \('league', ?'crew'\)\)/);
  assert.match(sqlText, /EXCEPTION WHEN duplicate_object THEN NULL/);
  assert.match(sqlText, /UPDATE player_leagues SET scope = 'crew'\s+WHERE id IN \(SELECT league_id FROM player_league_games WHERE game_type = 'daily'\)/);
  assert.match(sqlText, /UNDO|ROLLBACK/i);
});

test('NO BOARD reads the reader\'s leagues unfiltered: every board goes through boardScope / leaguesForBoard', () => {
  const boards = ['app/run/cfp/board/page.js', 'app/run/cfp/live/page.js', 'app/run/cfp/page.js', 'app/run/board/page.js', 'app/run/page.js',
    'app/october/board/page.js', 'components/boards/BoardPage.js', 'app/pickem/[sport]/page.js'];
  for (const b of boards) {
    const src = readFileSync(path.join(REPO, b), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/\bmyLeagues\s*\(/.test(src), `${b} must not call myLeagues directly`);
    // resolveBoard (15 Dec, the CFP default board) reads through leaguesForBoard too.
    assert.match(src, /boardScope\(|leaguesForBoard\(|resolveBoard\(/, `${b} reads leagues through lib/leagues/boardScope`);
  }
});

test('settings sections: a game section only when the league plays it (no Run CFP alias); a crew gets the bracket', () => {
  // Derik's "Silva NCAA Fantasy": League · The Run · CFP only. It lists on the bracket BOARD (alias) ...
  const runOnly = L(21, 'league', ['run', 'cfb']);
  assert.deepEqual(ids(boardLeagues([runOnly], 'bracket', 'cfb')), [21], 'the board alias still holds');
  // ... but its settings show no bracket rules, and the read-only Run block instead.
  assert.deepEqual(settingsSections(runOnly), { bracket: false, runCfp: true });
  assert.deepEqual(settingsSections(L(2, 'league', ['bracket', 'cfb'])), { bracket: true, runCfp: false });
  assert.deepEqual(settingsSections(L(3, 'league', ['bracket', 'cfb'], ['run', 'cfb'])), { bracket: true, runCfp: true });
  assert.deepEqual(settingsSections(L(4, 'crew', ['daily', null])), { bracket: true, runCfp: false });
  assert.deepEqual(settingsSections(L(5, 'league', ['pickem', 'nfl'])), { bracket: false, runCfp: false });
  assert.deepEqual(settingsSections(L(6, 'league', ['run', 'nfl'])), { bracket: false, runCfp: false }, 'The Run NFL is not the CFP block');
  assert.equal(RUN_CFP_SETTINGS_LINE, 'One six per round · each player locks at kickoff · burned players are gone for the playoffs.');
});

test('member label: display name first, else @handle, else "A member" - never "You"', () => {
  assert.equal(memberLabel({ name: 'Derik Silva', handle: 'derik' }), 'Derik Silva');
  assert.equal(memberLabel({ name: '  ', handle: 'derik' }), '@derik');
  assert.equal(memberLabel({ name: null, handle: null }), 'A member');
});

test('settings page wiring: sections from settingsSections, the Run CFP block, member names in the wide column', () => {
  const src = readFileSync(path.join(REPO, 'app/leagues/[id]/settings/page.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.doesNotMatch(src, /boardLeagues/, 'the settings page must not use the board alias');
  assert.match(src, /settingsSections\(/);
  assert.match(src, /!sections\.bracket \? null : await bracketSection/);
  assert.match(src, /sections\.runCfp \?[\s\S]*RUN_CFP_SETTINGS_LINE/);
  assert.match(src, /<span aria-hidden="true" \/>\s*<span className="lh-who">[\s\S]*memberLabel\(m\)/, 'an empty rank cell first, so the name is not squeezed into 24px');
  assert.doesNotMatch(src, /'You'/);
  const lib = readFileSync(path.join(REPO, 'lib/leagues/scopeSwitch.js'), 'utf8');
  assert.match(lib, /SELECT m\.user_id, u\.handle, u\.name FROM league_members/);
});
