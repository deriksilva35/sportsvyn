// lib/run/boardRanks.test.mjs - the options of the YOUR BOARDS control: order, ranks from the board's own rows, the pages' wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { standingIn, rankText, buildBoardOptions } from './boardRanks.js';
import { boardLeagues } from '../leagues/scope.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => readFileSync(path.join(REPO, f), 'utf8');
const L = (id, name, scope, ...games) => ({ id, name, scope, gameRows: games.map(([game_type, sport]) => ({ game_type, sport })) });

test('the options are exactly leaguesForBoard\'s boards for the game: Sportsvyn, then leagues, then crews', () => {
  const mine = [L(1, 'Crew A', 'crew', ['daily', null]), L(2, 'Office', 'league', ['run', 'nfl']), L(3, 'Mlb only', 'league', ['run', 'mlb']), L(4, 'Family', 'league', ['run', 'nfl']), L(5, 'Crew B', 'crew', ['run', 'nfl'])];
  const onBoard = boardLeagues(mine, 'run', 'nfl');
  const opts = buildBoardOptions(onBoard, {}, '/run/nfl');
  assert.deepEqual(opts.map((o) => o.key), ['sportsvyn', 'league-2', 'league-4', 'league-1', 'league-5']);
  assert.deepEqual(opts.map((o) => o.name), ['Sportsvyn', 'Office', 'Family', 'Crew A · Crew', 'Crew B · Crew']);
  assert.ok(!opts.some((o) => o.key === 'league-3'), 'a league of another sport is not on this board');
  assert.equal(opts[1].href, '/run/nfl/board?league=2', 'the same URL the board\'s ?league= reads');
  // 15 Dec: Sportsvyn is an explicit choice, so a league default cannot swallow it.
  assert.equal(opts[0].href, '/run/nfl/board?league=sportsvyn');
});

test('a rank is the row the board shows the reader; N is the board\'s row count; no row is "no entry yet"', () => {
  const rows = [{ userId: 8, rank: 1 }, { userId: 7, rank: 2 }, { userId: 9, rank: 2 }, { userId: 3, rank: 4 }];
  assert.deepEqual(standingIn(rows, 7), { rank: 2, total: 4 });
  assert.equal(rankText(standingIn(rows, 7)), '2nd of 4');
  assert.equal(standingIn(rows, 99), null);
  assert.equal(standingIn(rows, null), null);
  assert.equal(rankText(null), 'no entry yet');
  const opts = buildBoardOptions([L(2, 'Office', 'league', ['run', 'nfl'])], { sportsvyn: standingIn(rows, 7) }, '/run/cfp');
  assert.equal(rankText(opts[0].standing), '2nd of 4');
  assert.equal(rankText(opts[1].standing), 'no entry yet');
});

test('wiring: both pages rank through runLive (the Board page\'s own source), and the board reuses its rows', () => {
  const src = read('lib/run/boardRanks.js');
  // JOIN-FIRST: a league's standing is its own sixes (leagueId), the Board page's call too.
  assert.match(src, /runLive\(season, \{ sport, preview, previewSet, memberIds, joinedAt, now, leagueId \}\)/, 'same call shape as the Board page');
  assert.match(read('app/run/cfp/board/page.js'), /runLive\(season, \{ sport, preview: g\.preview, previewSet, memberIds, joinedAt, now, leagueId: picked\?\.id \?\? null \}\)/);
  assert.doesNotMatch(src, /rankRows/, 'no second ranking');
  assert.match(read('app/run/cfp/board/page.js'), /runBoardOptions\([\s\S]*known: \{ \[picked \? `league-\$\{picked\.id\}` : 'sportsvyn'\]: live\.rows \}/);
  assert.match(read('app/run/cfp/page.js'), /runBoardOptions\(/);
  // 15 Dec: the leagues come from resolveBoard (leaguesForBoard + the default board rule).
  assert.match(read('app/run/cfp/page.js'), /resolveBoard\(g\.uid, q\.league \?\? null, \{ game: 'run', sport,/);
});
