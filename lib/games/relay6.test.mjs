// lib/games/relay6.test.mjs - the three surfaces relay 6 touched.
//
// All three are about WHERE something sits, which is exactly what a render
// test cannot see and a source test can: a card above the grade rather than
// below it, a share block above the rows rather than under them, two lines
// under the hero rather than at the bottom of the page. Position is the
// whole change in each case, so position is what these assert.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (rel) => readFileSync(path.join(REPO, rel), 'utf8');

// ------------------------------------------------- 1: the mock exit

const RESULTS = src('components/sim/DraftResults.js');

test('the mock exit card carries the ratified copy, verbatim', () => {
  assert.match(RESULTS, /This one was practice/);
  assert.match(RESULTS, /The ranked Draft opens Tuesday\. Same rooms, same\s*\n?\s*engine, and it goes\s*\n?\s*on a leaderboard\./);
  assert.match(RESULTS, /Take a seat in the ranked Draft/);
  assert.match(RESULTS, /href="\/draft"/);
  assert.match(RESULTS, /href="\/games\/how-it-works">How the games work/);
});

test('it sits ABOVE the grade, which is the entire point', () => {
  const exit = RESULTS.indexOf('mock-exit');
  const grade = RESULTS.indexOf('grade-block');
  assert.ok(exit > 0 && grade > 0, 'both blocks exist');
  assert.ok(exit < grade,
    'the exit must precede the grade block - below it is past the roster, '
    + 'the ledger and the read, a scroll nobody making a decision performs');
});

test('NOTHING ELSE on that screen changed - the app-store banner stays', () => {
  // The item said the banner stays. It is rendered by the ROUTE, not by
  // DraftResults, so the check belongs there: the predicate that shows it
  // must be untouched, and it must still be the same one the tab bar uses.
  const page = src('app/sim/draft/[id]/page.js');
  assert.match(page, /const showTabBar = status !== 'in_progress' && !\(isRanked && status === 'completed'\)/);
  // 15 Dec: the inline app-store banner left the page; the site-wide top bar (components/appstore/GetTheAppBar.js) replaced it.
  assert.doesNotMatch(page, /GetTheAppBanner/);
  assert.match(page, /\{showTabBar && <SimTabBar \/>\}/);
});

test('the exit is on the MOCK results only, not the tracker or the ranked page', () => {
  // Practice is what the card is about. A tracked room is a real draft and a
  // ranked completion already belongs to Games - neither should be told
  // "this one was practice".
  assert.doesNotMatch(src('components/sim/TrackerResults.js'), /mock-exit|This one was practice/);
  assert.doesNotMatch(src('components/draft/RankedComplete.js'), /mock-exit|This one was practice/);
});

// ------------------------------------------------- 2: the Daily share

const BOARD = src('components/daily/season/SeasonBoard.js');

test('the share block is ABOVE the grade rows', () => {
  const share = BOARD.indexOf('className="sbd-share"');
  const grade = BOARD.indexOf('className="sbd-grade"');
  assert.ok(share > 0 && grade > 0);
  assert.ok(share < grade, 'the share must precede the grade rows');
});

test('the button reads "Share your board", and actually shares', () => {
  assert.match(BOARD, /Share your board/);
  assert.doesNotMatch(BOARD, /\{copied \? 'Copied' : 'Copy'\}/, 'the old Copy label is gone');
  // A button labelled Share that only writes the clipboard is a small lie on
  // a phone. Same order ShareGrade uses: share sheet, then clipboard.
  assert.match(BOARD, /if \(navigator\.share\)/);
  assert.match(BOARD, /await navigator\.share\(\{ text: shareText \}\)/);
  assert.match(BOARD, /await navigator\.clipboard\.writeText\(shareText\)/);
  const s = BOARD.indexOf('navigator.share');
  const c = BOARD.indexOf('navigator.clipboard.writeText(shareText)');
  assert.ok(s < c, 'the share sheet is tried before the clipboard fallback');
});

test('the glyph row is still exactly the size the Daily mock uses', () => {
  // Not changed by this relay, and asserted so that MOVING the block cannot
  // quietly become RESIZING it. The mock is the spec.
  const css = src('components/daily/season/seasonBoard.css');
  const mock = src('docs/design/daily-full-mock-v3.html');
  assert.match(mock, /\.g\{font-family:var\(--mono\);font-size:18px;letter-spacing:\.09em;line-height:1\.5\}/);
  assert.match(css, /\.sbd-share \.sbd-g \{ font-family: var\(--font-mono\); font-size: 18px; letter-spacing: \.09em; line-height: 1\.5; \}/);
});

test('the caption copy is untouched, bar the percentage it now formats', () => {
  // The item said to leave the caption alone, and its SHAPE is unchanged:
  // edition/practice, year, then points, percentage and clock. What changed is
  // where the percentage comes from - pctOfCeiling, the one formatter, which
  // prints one decimal and OMITS itself entirely when there is no ceiling.
  // The old `{grade.pct}%` is what made a 2363.1-of-2371.1 board read "100%".
  assert.match(BOARD, /\{ranked \? edition : 'Practice'\} · \{year\}/);
  assert.match(BOARD, /\{grade\.mine\.toLocaleString\(\)\} pts\{pctLabel \? ` · \$\{pctLabel\}` : ''\} · \{clockLabel\}/);
  assert.doesNotMatch(BOARD, /\{grade\.pct\}%/, 'no surface prints the whole-number pct any more');
});

test('the old sportsvyn.com/daily/board caption line is retired (relay mon-18 item 4)', () => {
  // The link travels in what the button sends (the short sportsvyn.com/daily,
  // lib/daily/shareCard.js), not as a third caption line under the glyphs.
  const cap = /<div className="sbd-cap">([\s\S]*?)<\/div>/.exec(BOARD);
  assert.ok(cap, 'the caption block is still there');
  assert.doesNotMatch(cap[1], /SHARE_URL/, 'no URL line in the caption');
  assert.doesNotMatch(BOARD, /sportsvyn\.com\$\{DAILY_V2_PATH\}/, 'the long share URL is not built here any more');
  assert.match(BOARD, /const SHARE_URL = CARD_SHARE_URL;/, 'the text share uses the card\'s short link');
});

// ------------------------------------------------- 3: /games for a stranger

// GAMES v3: the pane is components/games/LobbyV3.js now. The stranger block
// and both explainer entrances moved with it deliberately - the mock draws
// neither, and relay 6's decision outranks a layout mock on a surface the
// launch email links to.
const GAMES = src('app/games/page.js') + '\n' + src('components/games/LobbyV3.js');

test('the stranger lines are verbatim and sit under the hero', () => {
  assert.match(GAMES, /Free\. An email and a handle\. Nothing to install\./);
  assert.match(GAMES, /How to play each game/);
  // GAMES v3: Read the game and the pane links are both gone from this
  // screen, so the block's neighbours are new - it sits after the week's
  // foot line and before the always-rendered explainer ghost.
  const foot = GAMES.indexOf('className="gv-foot">{v.foot}');
  const lines = GAMES.indexOf('lob-stranger');
  const more = GAMES.indexOf('className="gv-more"');
  assert.ok(foot > -1 && foot < lines, "under the week's foot line");
  assert.ok(lines < more, 'and above the explainer ghost');
});

test('they are SIGNED OUT only, and the existing ghost link is untouched', () => {
  assert.match(GAMES, /\{!signedIn && \(\s*\n\s*<div className="lob-stranger">/);
  // The always-rendered link stays for everyone - this is a second entrance,
  // not a replacement. On v3 it is the .gv-more ghost.'
  assert.match(GAMES, /href="\/games\/how-it-works">How the games work/);
});

test('both explainer links point where the email points', () => {
  const email = src('docs/email/launch-email-sep8.html');
  assert.match(email, /https:\/\/sportsvyn\.com\/games\/how-it-works/);
  // COUNT HREFS, NOT MENTIONS. A comment on this page explains why the
  // explainer reads no session, and it names the path - counting bare
  // occurrences picked that prose up as a third link.
  assert.equal((GAMES.match(/href="\/games\/how-it-works"/g) ?? []).length, 2,
    'two entrances to the one explainer: the stranger block, and the foot ghost');
});
