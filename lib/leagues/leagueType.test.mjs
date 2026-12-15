// lib/leagues/leagueType.test.mjs - the words and the pure rules of league types part 2 (no database).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScope, scopeOptions, scopeSwitchLabels, SCOPE_HELP, CREATE_FOOT, gameName, gameShort, gameVersion, gameHref, lockLabel, runBackBody } from './leagueType.js';
import { isSchemaGap, GAP_REFUSAL, tolerateGap, refuseOnGap } from './schemaGap.js';

test('parseScope: default league, crew, and refuses anything else', () => {
  assert.deepEqual(parseScope(undefined), { ok: true, scope: 'league' });
  assert.deepEqual(parseScope(''), { ok: true, scope: 'league' });
  assert.deepEqual(parseScope('crew'), { ok: true, scope: 'crew' });
  assert.deepEqual(parseScope('league'), { ok: true, scope: 'league' });
  assert.equal(parseScope('everyone').ok, false);
  assert.equal(parseScope('CREW').ok, false);
});

test('the create sheet carries the locked mock copy, with the game filled in', () => {
  const [one, crew] = scopeOptions({ name: 'The Run · CFP', board: 'the CFP board' });
  assert.equal(one.title, 'Just this game');
  assert.equal(one.body, 'The Run · CFP only. It shows on the CFP board, and only people who join can see its scores and chat.');
  assert.equal(crew.title, 'A crew · every game');
  assert.match(crew.body, /Your group follows you to every game: The Run, Daily, Pick'em, Weekly and Draft\. Each board ranks only the members who played that game\./);
  assert.match(CREATE_FOOT, /The owner can switch between league and crew later\./);
});

test('the settings switch labels and helper are the mock\'s', () => {
  assert.deepEqual(scopeSwitchLabels('The Run · NFL'), { league: 'League · The Run · NFL only', crew: 'Crew · every game' });
  assert.match(SCOPE_HELP, /^Switching to a crew puts it on every game's board\./);
});

test('game names: the Run football games, the Daily, the rest', () => {
  assert.equal(gameName('run', 'cfb'), 'The Run · CFP');
  assert.equal(gameName('run', 'nfl'), 'The Run · NFL');
  assert.equal(gameShort('run', 'nfl'), 'NFL');
  assert.equal(gameVersion('run', 'nfl'), 'NFL playoffs');
  assert.equal(gameHref('run', 'cfb'), '/run/cfp');
  assert.equal(gameHref('pickem', 'nfl'), '/games');
  assert.equal(gameName('daily', 'all'), 'The Daily');
  assert.equal(gameName('pickem', 'nfl'), "Pick'em · NFL");
});

test('the invite card line reads like the mock', () => {
  const body = runBackBody({ ownerHandle: 'dee', version: 'NFL playoffs', oldVersion: 'CFP', inCount: 7, oldCount: 12, lockAt: '2027-01-09T18:00:00Z' });
  assert.match(body, /^@dee started the NFL playoffs version\. 7 of 12 from the CFP league are in\. Picks lock Sat Jan 9 · 1:00 PM ET\.$/);
  assert.equal(lockLabel(null), null);
});

test('lock times are in the reader\'s zone (the Play header\'s), not hard-wired ET', () => {
  const pac = runBackBody({ ownerHandle: 'dee', version: 'NFL playoffs', oldVersion: 'CFP', inCount: 7, oldCount: 12, lockAt: '2027-01-09T18:00:00Z', tz: 'America/Los_Angeles' });
  assert.match(pac, /Picks lock Sat Jan 9 · 10:00 AM PST\.$/);
  assert.equal(lockLabel('2027-01-09T18:00:00Z', 'America/Los_Angeles'), 'Sat Jan 9 · 10:00 AM PST');
});

test('isSchemaGap: undefined_table / undefined_column by code or message; nothing else', () => {
  assert.equal(isSchemaGap({ code: '42P01', message: 'relation "league_invites" does not exist' }), true);
  assert.equal(isSchemaGap({ code: '42703', message: 'column l.run_back_of does not exist' }), true);
  assert.equal(isSchemaGap({ code: '42703', message: 'column g.id does not exist' }), false, 'a bug in a query is not a gap');
  assert.equal(isSchemaGap({ code: '42P01' }), false);
  assert.equal(isSchemaGap(new Error('relation "league_invites" does not exist')), true);
  assert.equal(isSchemaGap(new Error('column "run_back_of" does not exist')), true);
  assert.equal(isSchemaGap({ code: '23505' }), false);
  assert.equal(isSchemaGap(new Error('connection refused')), false);
  assert.equal(isSchemaGap(null), false);
});

test('tolerateGap / refuseOnGap: a gap degrades, anything else still throws', async () => {
  const gap = () => { throw Object.assign(new Error('relation "league_invites" does not exist'), { code: '42P01' }); };
  assert.deepEqual(await tolerateGap(gap, []), []);
  assert.deepEqual(await refuseOnGap(gap), { ok: false, reason: GAP_REFUSAL, code: 'not_ready' });
  const boom = () => { throw new Error('connection refused'); };
  await assert.rejects(() => tolerateGap(boom, []), /connection refused/);
  await assert.rejects(() => refuseOnGap(boom), /connection refused/);
});

// ---------------------------------------------------------------- the /j page's CFP words (15 Dec)

test('CFP invite: Run CFP chips and join line; bracket CFP before and after the lock; other leagues unchanged', async () => {
  const { inviteChips, joinWindowLine, rulesLine, CFP_RUN_JOIN_LINE } = await import('./describe.js');
  const { cfpRows } = await import('./invite.js');
  const LOCK = '2026-12-19T01:00:00Z';
  const BEFORE = new Date('2026-12-15T12:00:00Z'); const AFTER = new Date('2026-12-20T00:00:00Z');
  const base = { span: 'season', format: 'table', scoring: 'total', late_joins: true, members: 1, max_members: 100 };
  const run = { ...base, games: ['run'], cfp: cfpRows([{ game_type: 'run', sport: 'cfb' }], BEFORE) };
  assert.deepEqual(inviteChips(run), ['The Run', 'CFP', 'Playoffs']);
  assert.equal(joinWindowLine(run, BEFORE), "Join anytime. Each round's picks lock at kickoff.");
  assert.equal(CFP_RUN_JOIN_LINE, "Join anytime. Each round's picks lock at kickoff.");
  assert.equal(rulesLine(run), 'Total points · 1 member', 'a Run CFP league drops Table');
  assert.equal(rulesLine({ ...run, members: 4 }), 'Total points · 4 members');
  const br = { ...base, games: ['bracket'], cfp: { ...cfpRows([{ game_type: 'bracket', sport: 'cfb' }], BEFORE), bracketLockAt: LOCK } };
  assert.deepEqual(inviteChips(br), ['The Bracket', 'CFP', 'Playoffs']);
  assert.equal(joinWindowLine(br, BEFORE), 'Join anytime before brackets lock, Fri Dec 18 · 5:00 PM PT.');
  assert.equal(joinWindowLine(br, AFTER), 'Brackets are locked: you can still join and follow the board.');
  const both = { ...base, games: ['run', 'bracket'], cfp: { run: true, bracket: true, only: true, bracketLockAt: LOCK } };
  assert.deepEqual(inviteChips(both), ['The Run', 'The Bracket', 'CFP', 'Playoffs']);
  assert.equal(rulesLine(both), 'Total points · 1 member', 'Run + Bracket is still a Run CFP league');
  assert.equal(rulesLine(br), 'Total points · Table · 1 member', 'a bracket-only league keeps its table');
  assert.equal(joinWindowLine(both, BEFORE), "Join anytime. Each round's picks lock at kickoff. Brackets lock Fri Dec 18 · 5:00 PM PT.");
  // a non-CFP league keeps its chips and the season line
  const pk = { ...base, max_members: 12, games: ['pickem'], cfp: cfpRows([{ game_type: 'pickem', sport: 'nfl' }]) };
  assert.deepEqual(inviteChips(pk), ["Pick'em", 'Season', 'Table']);
  assert.equal(joinWindowLine(pk, BEFORE), 'Joins stay open all season');
  assert.equal(rulesLine(pk), 'Total points · Table · 1 of 12 members');
  // a league with the Run CFP AND something else is not a CFP league for these words
  assert.equal(cfpRows([{ game_type: 'run', sport: 'cfb' }, { game_type: 'daily', sport: null }]).only, false);
});
