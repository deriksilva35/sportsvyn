// Which board a CFP game opens on, and the phone rows (15 Dec). Pure rules + the pages' wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultBoard, boardCookieLine, boardCookieName, SPORTSVYN_BOARD } from './defaultBoard.js';
import { youName, roundWord, phoneRoundLine, phoneBracketLine } from './phoneRows.js';
import { buildBoardOptions } from '../run/boardRanks.js';

const src = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const crew = (l) => l.scope === 'crew';
const L = [
  { id: 5, name: 'Old league', my_joined_at: '2026-11-01T00:00:00Z' },
  { id: 21, name: 'Silva NCAA Fantasy', my_joined_at: '2026-12-15T17:44:01Z' },
  { id: 9, name: 'The crew', scope: 'crew', my_joined_at: '2026-12-15T20:00:00Z' },
];

test('a ?league= link always wins - an id, or sportsvyn for the public board', () => {
  assert.deepEqual(defaultBoard(L, { wanted: '5', remembered: '21', isCrew: crew }), { param: '5', source: 'link' });
  assert.deepEqual(defaultBoard(L, { wanted: SPORTSVYN_BOARD, remembered: '21', isCrew: crew }), { param: null, source: 'link' });
  // an id that is not theirs still reaches the page as asked (it 404s there, as before)
  assert.deepEqual(defaultBoard(L, { wanted: '777', isCrew: crew }), { param: '777', source: 'link' });
});

test('then the board they last chose, while it is still theirs', () => {
  assert.deepEqual(defaultBoard(L, { remembered: '5', isCrew: crew }), { param: '5', source: 'remembered' });
  assert.deepEqual(defaultBoard(L, { remembered: SPORTSVYN_BOARD, isCrew: crew }), { param: null, source: 'remembered' });
  assert.equal(defaultBoard(L, { remembered: '777', isCrew: crew }).source, 'league', 'a league they left is forgotten');
});

test('then their newest private league (crews only after leagues); Sportsvyn only with none', () => {
  assert.deepEqual(defaultBoard(L, { isCrew: crew }), { param: '21', source: 'league' });
  assert.deepEqual(defaultBoard([L[2]], { isCrew: crew }), { param: '9', source: 'league' });
  assert.deepEqual(defaultBoard([], { isCrew: crew }), { param: null, source: 'sportsvyn' });
});

test('the remembered cookie: one per game and sport, only a board value is written', () => {
  assert.equal(boardCookieName('run', 'cfb'), 'sv_board_run_cfb');
  assert.equal(boardCookieName('bracket', 'cfb'), 'sv_board_bracket_cfb');
  assert.match(boardCookieLine('run', 'cfb', '21'), /^sv_board_run_cfb=21; Path=\/; Max-Age=\d+; SameSite=Lax$/);
  assert.match(boardCookieLine('bracket', 'cfb', 'sportsvyn'), /^sv_board_bracket_cfb=sportsvyn;/);
  for (const v of [null, '', 'x;y', '0', '../']) assert.equal(boardCookieLine('run', 'cfb', v), null, String(v));
});

test('the Sportsvyn option is an explicit choice (?league=sportsvyn), so a league default cannot swallow it', () => {
  const [sv] = buildBoardOptions([], {}, '/run/cfp');
  assert.equal(sv.href, '/run/cfp/board?league=sportsvyn');
});

test('wiring: all three pages resolve the default; /run/cfp never defaults into a join step; the control remembers', () => {
  for (const rel of ['app/run/cfp/page.js', 'app/run/cfp/board/page.js', 'app/bracket/cfp/board/page.js']) {
    assert.match(src(rel), /resolveBoard\(g\.uid, q\.league \?\? null, \{ game: '(run|bracket)'/, rel);
  }
  assert.match(src('app/run/cfp/page.js'), /if \(jf\.pick\?\.kind === 'join' && choice\.source !== 'link'\) jf = await runContests\(g\.uid, contest, sport, null, choice\.leagues\)/);
  assert.match(src('lib/leagues/core.js'), /m\.joined_at AS my_joined_at/);
  const bc = src('components/boards/BoardsControl.js');
  assert.match(bc, /try \{\s*const line = boardCookieLine\(game, sport, new URLSearchParams\(window\.location\.search\)\.get\('league'\)\);/);
  assert.match(src('components/run/cfp/CfpBoard.js'), /game="run"/);
  assert.match(src('components/run/cfp/CfpFive.js'), /game="run"/);
  assert.match(src('components/bracketGame/BracketBoard.js'), /game="bracket"/);
});

test('phone rows: full handle with (you), rounds folded under the name', () => {
  assert.equal(youName('alisilva'), 'alisilva (you)');
  assert.equal(youName(null), 'You');
  assert.deepEqual(['RD1', 'QF', 'SEMIS', 'FINAL', 'WC', 'SB LXI', 'TEST RD 1'].map(roundWord), ['Rd1', 'QF', 'Semis', 'Final', 'WC', 'SB LXI', 'TEST RD 1']);
  const cols = ['first_round', 'quarterfinal', 'semifinal', 'final'].map((round, i) => ({ round, short: ['RD1', 'QF', 'SEMIS', 'FINAL'][i] }));
  assert.equal(phoneRoundLine(cols, { first_round: { kind: 'set' } }), 'Rd1 set · QF – · Semis – · Final –');
  assert.equal(phoneRoundLine(cols, { first_round: { kind: 'final', points: 41.5 }, quarterfinal: { kind: 'live', points: 7 } }), 'Rd1 41.5 · QF 7 · Semis – · Final –');
  assert.equal(phoneBracketLine({ champ: { name: 'Oregon' }, maxLeft: 180 }), 'Champ Oregon · Max 180');
});

test('phone layout CSS: 3 columns under 600px, round cells hidden, handle wraps; full table at 600+', () => {
  const run = src('app/run/cfp/cfp.css');
  const m = run.match(/@media \(max-width: 599px\) \{([\s\S]*?)\n\}/g)?.find((b) => b.includes('.cf-rk-ph')) ?? '';
  assert.match(m, /\.cf-rk \{ grid-template-columns: 26px minmax\(0, 1fr\) 52px; \}/);
  assert.match(m, /\.cf-rk > \.c \{ display: none; \}/);
  assert.match(m, /\.cf-rk \.h em \{ white-space: normal;[^}]*overflow-wrap: anywhere;/);
  assert.match(run, /\.cf-rk-ph \{ display: none; \}/, 'the line is phone-only');
  assert.match(run, /\.cf-rk-six \{[^}]*max-width: 100%; overflow: hidden;/, 'YOUR SIX cannot spill into the RD1 cell');
  const bk = src('app/bracket/cfp/bracket.css');
  assert.match(bk, /@media \(max-width: 599px\) \{[\s\S]*?\.bk-rk \{ grid-template-columns: 26px minmax\(0, 1fr\) 44px; \}[\s\S]*?\.bk-rk > \.ch, \.bk-rk > \.mx \{ display: none; \}/);
  assert.match(src('components/run/cfp/CfpBoard.js'), /youName\(r\.handle\)/);
  assert.match(src('components/bracketGame/BracketBoard.js'), /youName\(r\.handle\)/);
  // the header's CHAMP is hidden on a phone with its column, so the header stays one line
  assert.match(src('components/bracketGame/BracketBoard.js'), /<span className="ch">CHAMP<\/span>/);
});
