// lib/run/practice.test.mjs - NFL PRACTICE ROUNDS (Derik, 26 Dec): the pure halves. Named-set preview rounds say
// "Practice", sit on the Play page below the CFP games, are open to a league's home, and mint nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPracticeRound, roundTag, practiceShort } from './practice.js';
import { previewStrip, roundTitle } from './cfpView.js';
import { PLAY_REGISTRY, nflPracticeItem, practiceBody, listedGames } from '../games/playRegistry.js';
import { groupsFor, phaseOf } from '../games/playLobby.js';
import { shapeOpenGames } from '../leagues/openGames.js';
import { isEligibleContest } from '../coins/rules.js';

const NOW = new Date('2026-12-26T18:00:00Z');
const practice = { sport: 'nfl', game_type: 'run', meta: { preview: true, preview_set: 'nfl-wk', label: 'TEST WK 17' } };
const unnamed = { sport: 'nfl', game_type: 'run', meta: { preview: true, label: 'TEST RD 1' } };
const real = { sport: 'nfl', game_type: 'run', meta: { round: 'wild_card' } };

test('LABEL RULE: only a NAMED preview set is practice; the unnamed set and real rounds keep their words', () => {
  assert.equal(isPracticeRound(practice), true);
  assert.equal(isPracticeRound(unnamed), false);
  assert.equal(isPracticeRound(real), false);
  assert.equal(isPracticeRound({ meta: { preview_set: 'x' } }), false, 'a set name without preview is a real round');
  assert.equal(roundTag(practice), 'PRACTICE');
  assert.equal(roundTag(unnamed), 'PREVIEW');
  assert.equal(roundTag(real), null);
  assert.equal(practiceShort('TEST WK 17'), 'WK 17 \u00b7 Practice');
  assert.ok(practiceShort('TEST WK 18').length <= 16, 'short enough for a chip at 390px');
  assert.equal(roundTitle({ meta: practice.meta }, 'nfl'), 'WK 17 \u00b7 Practice');
  assert.equal(roundTitle({ meta: unnamed.meta }, 'nfl'), 'TEST RD 1');
});

test('THE CHIPS: a practice strip says Practice on every chip; the unnamed strip keeps TEST RD', () => {
  const rounds = [{ id: 1, roundIndex: 1, label: 'TEST WK 17', settled: false, kickoffs: [] }, { id: 2, roundIndex: 2, label: 'TEST WK 18', settled: false, kickoffs: [] }];
  assert.deepEqual(previewStrip(rounds, { currentId: 1, practice: true }).map((r) => r.short), ['WK 17', 'WK 18']);
  assert.ok(previewStrip(rounds, { practice: true }).every((r) => r.dates.startsWith('Practice')), 'the chip says Practice');
  assert.deepEqual(previewStrip(rounds, { currentId: 1 }).map((r) => r.short), ['TEST WK 17', 'TEST WK 18']);
});

test('THE PLAY CARD: in the NFL group before the real Run, the ruling words, PICK -> /run/nfl, no lobby flag, never the regular nfl-run card', () => {
  const keys = PLAY_REGISTRY.map((e) => e.key);
  const e = PLAY_REGISTRY.find((x) => x.key === 'nfl-practice');
  assert.equal(e.sport, 'nfl', 'listed in the NFL group, not CFB (27 Dec)');
  assert.equal(keys.indexOf('nfl-practice'), keys.indexOf('nfl-run') - 1, 'registry order: right before the real NFL Run');
  assert.equal(e.kicker, 'NFL PLAYOFF FANTASY \u00b7 PRACTICE');
  assert.equal(e.cta, 'PICK');
  assert.equal(e.href, '/run/nfl');
  assert.equal(e.flag, undefined, 'it does not wait for RUN_NFL_LOBBY');
  assert.equal(practiceBody, 'Weeks 17\u201318, just for fun. Real game starts with the Wild Card, Jan 16.');
  assert.notEqual(e.key, 'nfl-run');
  assert.equal(listedGames(PLAY_REGISTRY, { RUN_NFL_LOBBY: 'on' }).some((x) => x.key === 'nfl-practice'), false, 'not on the explainer');
});

test('THE PLAY CARD STATE: shown with a lock ahead, hidden with no state', () => {
  const e = PLAY_REGISTRY.find((x) => x.key === 'nfl-practice');
  assert.equal(nflPracticeItem(e, null), null, 'no practice round -> no card');
  const item = nflPracticeItem(e, { contest: { id: 360 }, next: { kickoffAt: '2026-12-27T18:00:00Z' } });
  assert.equal(item.status, practiceBody);
  assert.equal(item.locksAt, '2026-12-27T18:00:00.000Z');
  assert.equal(phaseOf(item, NOW), 'open');
  // it lands in the NFL group, not with The Bracket
  const bracket = { key: 'cfb-bracket', sport: 'cfb', locksAt: '2026-12-27T01:00:00.000Z', title: 'b' };
  const g = groupsFor([bracket, item], { now: NOW, chip: 'all' });
  const groupOf = (k) => g.groups.find((x) => x.rows.some((r) => r.key === k));
  assert.notEqual(groupOf('nfl-practice'), groupOf('cfb-bracket'));
  assert.equal(groupOf('nfl-practice').rows.length, 1);
});

test('OPEN GAMES: a league home offers a NAMED practice round, never the unnamed preview', () => {
  const row = (meta) => ({ id: 360, sport: 'nfl', season_year: 2026, week: null, locks_at: '2026-12-27T18:00:00Z', settled: false, meta });
  assert.equal(shapeOpenGames([row({ preview: true, preview_set: 'nfl-wk' })], { now: NOW }).length, 1);
  assert.equal(shapeOpenGames([row({ preview: true })], { now: NOW }).length, 0);
  assert.equal(shapeOpenGames([row({ preview: true, preview_set: '' })], { now: NOW }).length, 0);
  assert.equal(shapeOpenGames([row({ round: 'wild_card' })], { now: NOW }).length, 1, 'real rounds unchanged');
  assert.equal(shapeOpenGames([row({ preview: true, preview_set: 'nfl-wk' })], { now: NOW, flagOn: () => false }).length, 0);
});

test('COINS: every preview round (named or not) is ineligible; real Run rounds still are', () => {
  assert.equal(isEligibleContest({ game_type: 'run', sport: 'nfl', meta: { preview: true, preview_set: 'nfl-wk' } }), false);
  assert.equal(isEligibleContest({ game_type: 'run', sport: 'nfl', meta: { preview: true } }), false);
  assert.equal(isEligibleContest({ game_type: 'run', sport: 'mlb', meta: { preview: true } }), false);
  assert.equal(isEligibleContest({ game_type: 'run', sport: 'cfb', meta: { preview: true } }), false);
  assert.equal(isEligibleContest({ game_type: 'run', sport: 'nfl', meta: {} }), true);
  assert.equal(isEligibleContest({ game_type: 'run', sport: 'cfb', meta: { round: 'first_round' } }), true);
  assert.equal(isEligibleContest({ game_type: 'weekly', sport: 'nfl' }), true, 'a contest with no meta still reads');
});

test('RUN IT BACK is not offered while the league\'s own game is open (27 Dec: league 22 was run back into the CFP Run)', async () => {
  const { ownGameOpen, runBackTargets } = await import('../leagues/openGames.js');
  const open = [{ key: 'run:nfl', game: 'run', sport: 'nfl' }, { key: 'run:cfb', game: 'run', sport: 'cfb' }];
  const nflLeague = [{ game_type: 'run', sport: 'nfl' }];
  assert.equal(ownGameOpen(open, nflLeague), true, 'its NFL round is open: no card');
  assert.equal(ownGameOpen([open[1]], nflLeague), false, 'its game closed, another open: the card may show');
  assert.equal(ownGameOpen(open, []), false, 'a league with no games');
  assert.deepEqual(runBackTargets([open[1]], nflLeague).map((g) => g.key), ['run:cfb'], 'targets unchanged');
  const src = (await import('node:fs')).readFileSync(new URL('../leagues/leagueInvites.js', import.meta.url), 'utf8');
  assert.match(src, /if \(ownGameOpen\(openNow, gameRows\)\) return null;/, 'the owner\'s card');
  assert.match(src, /if \(ownGameOpen\(openNow, gameRows\)\) return \{ ok: false, [^}]*code: 'own_open' \};/, 'and the action itself');
});
