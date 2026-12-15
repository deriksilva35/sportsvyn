// components/bracketGame/bracketScreens.test.mjs - The Bracket · CFP's read-only screens, RENDERED:
// the head, the tree (colours by state, hidden panel), the board (links only when the server sent one,
// the tiebreak line only when the server sent it, house rows) and the rules (generated from the shape).
// The shape here is a hand-rolled 4-team bracket on purpose: these components know no "CFP" and no "12".

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { install } from '../../lib/testing/nextResolve.mjs';
import { stubPath } from '../../lib/testing/stubDir.mjs';
install();

const F = (n) => stubPath(`__bk_${n}.mjs`);
const MAP = { 'next/link': 'link', 'next/navigation': 'nav' };
registerHooks({ resolve(spec, ctx, next) {
  if (MAP[spec]) return { url: pathToFileURL(F(MAP[spec])).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runLeague')) return { url: pathToFileURL(F('leagueAction')).href, shortCircuit: true };
  return next(spec, ctx);
} });

let React, html, M = {};
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  writeFileSync(F('nav'), "export function useRouter(){return {push(){},refresh(){}};}\n");
  writeFileSync(F('leagueAction'), 'export async function createRunLeagueAction(){return {ok:true};}\nexport async function joinRunLeagueAction(){return {ok:true};}\n');
  React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  html = (C, props) => renderToStaticMarkup(React.createElement(C, props));
  M.Head = (await import('./BracketHead.js')).default;
  const tree = await import('./BracketTree.js');
  M.Tree = tree.default; M.Hidden = tree.BracketHidden;
  M.Board = (await import('./BracketBoard.js')).default;
  const how = await import('./BracketHow.js');
  M.How = how.default; M.rules = how.bracketRules;
  M.vt = await import('./BracketViewToggle.js');
});
after(() => { for (const n of ['link', 'nav', 'leagueAction']) { try { unlinkSync(F(n)); } catch { /* gone */ } } });

const SHAPE = {
  key: 'mini',
  rounds: [{ key: 'first_round', label: 'Semifinal', short: 'SF', points: 10 }, { key: 'final', label: 'Final', short: 'F', points: 20 }],
  slots: [
    { id: 'S1', round: 0, a: { seed: 1 }, b: { seed: 4 } },
    { id: 'S2', round: 0, a: { seed: 2 }, b: { seed: 3 } },
    { id: 'F', round: 1, a: { from: 'S1' }, b: { from: 'S2' } },
  ],
};
const TEAMS = { 11: { name: 'Georgia', seed: 1 }, 12: { name: 'Utah', seed: 2 }, 13: { name: 'Texas', seed: 3 }, 14: { name: 'Miami', seed: 4 } };

test('head: the pill, the title and three tabs; PREVIEW only when asked', () => {
  const h = html(M.Head, { tab: 'board', title: 'BOARD' });
  assert.match(h, /THE BRACKET · CFP/);
  assert.deepEqual([...h.matchAll(/class="cf-tab[^"]*"[^>]*href="([^"]+)"/g)].map((m) => m[1]), ['/bracket/cfp', '/bracket/cfp/board', '/bracket/cfp/how']);
  assert.match(h, /class="cf-tab on"[^>]*>Board</);
  assert.doesNotMatch(h, /PREVIEW|ADMIN ONLY/);
  // flag off + the admin: the REAL contest, labelled as not listed yet - never "preview" (contest 288, 7 Dec)
  const a = html(M.Head, { title: 'X', adminOnly: true });
  assert.match(a, /data-admin-only="1"[^>]*>ADMIN ONLY</);
  assert.doesNotMatch(a, /preview/i);
});

test('tree: green right, red struck wrong, red dead, grey open - by the engine verdict, never recomputed', () => {
  const h = html(M.Tree, {
    shape: SHAPE, teams: TEAMS, picks: { S1: 11, S2: 13, F: 11 },
    per: { S1: 'right', S2: 'wrong', F: 'open' }, points: 10, maxLeft: 30, champId: 11, editHref: '/bracket/cfp',
  });
  assert.match(h, /data-slot="S1" data-state="right"/);
  assert.match(h, /data-slot="S2" data-state="wrong"/);
  assert.match(h, /data-slot="F" data-state="open"/);
  assert.match(h, /class="bk-box wrong"[^>]*><span class="bk-bx"><span class="t"><span class="full">3 Texas</);
  assert.match(h, /data-tile="points"><div class="l">POINTS<\/div><b>10</);
  assert.match(h, /data-tile="maxleft"><div class="l">MAX LEFT<\/div><b>30</);
  assert.match(h, /<div class="l">CHAMP<\/div><b>GEORGIA</);
  assert.match(h, /<span>R1 · 10<\/span><span>TITLE · 20<\/span>/, 'short column heads, so 390px never wraps them');
  // each box carries the matchup this reader has there, as seeds; a fed side is the seed they picked
  assert.match(h, /data-vs="S1">1 v 4</);
  assert.match(h, /data-vs="F">1 v 3</, 'the title box: their S1 winner (Georgia, 1) v their S2 winner (Texas, 3)');
  assert.match(h, /data-edit-picks="1"/, 'own bracket before the lock: the Edit picks link');
  assert.match(h, /still alive/);
  // A dead champion is red and struck in the tile; an unpicked slot is a dash.
  const dead = html(M.Tree, { shape: SHAPE, teams: TEAMS, picks: { S1: 14 }, per: { S1: 'wrong', F: 'dead' }, champId: 14 });
  assert.match(dead, /bk-tile champ out/);
  assert.match(dead, /data-slot="F" data-state="empty">–</);
  assert.match(dead, /data-vs="F">4 v \?</, 'an unpicked feeder is a ?');
  assert.doesNotMatch(dead, /data-edit-picks/, 'no Edit picks link unless the page gave one');
});

test('hidden panel says Hidden until the lock', () => {
  assert.match(html(M.Hidden, { name: 'dana' }), /Hidden until the lock[\s\S]*dana&#x27;s bracket opens/);
});

const ROWS = [
  { userId: 5, handle: 'dana', house: false, rank: 1, points: 40, maxLeft: 280, champ: { name: 'Georgia', out: false }, guess: '34-27 · 61', href: '/bracket/cfp/dana' },
  { userId: 7, handle: 'me', house: false, rank: 2, points: 30, maxLeft: 250, champ: { name: 'Utah', out: true }, guess: '31-24 · 55', href: '/bracket/cfp/me' },
  { userId: 501, handle: 'The_Chalk', house: true, rank: 3, points: 20, maxLeft: 260, champ: { name: 'Georgia', out: false }, guess: null, href: null },
];
const BOARDS = [
  { key: 'sportsvyn', name: 'Sportsvyn', crew: false, href: '/bracket/cfp/board', standing: { rank: 2, total: 3 } },
  { key: 'league-4', name: 'Silva Family', crew: false, href: '/bracket/cfp/board?league=4', standing: null },
];

test('board: the Run\'s YOUR BOARDS control, tiles, columns, house mark, struck eliminated champ', () => {
  const h = html(M.Board, { rows: ROWS, me: ROWS[1], boards: BOARDS, viewerId: 7, total: 3, locked: true, maxPoints: 280 });
  assert.match(h, /YOUR BOARDS/);
  assert.match(h, /<span class="bc-name">Sportsvyn<\/span><span class="bc-rank">2nd of 3<\/span>/, 'Sportsvyn first');
  assert.match(h, /<b>2nd<\/b><span>You<\/span>/);
  assert.match(h, /<b>30<\/b><span>Points<\/span>/);
  assert.match(h, /<b>250<\/b><span>Best possible<\/span>/);
  assert.match(h, /<span>#<\/span><span>PLAYER<\/span><span class="ch">CHAMP<\/span>/);
  assert.match(h, /<em>The_Chalk<small> · house<\/small><\/em>/);
  assert.match(h, /class="ch out">Utah</, 'an eliminated champ is struck red');
  assert.match(h, /class="ch">Georgia</);
  // 15 Dec: the reader's row names them - "me (you)", not a bare "You".
  assert.match(h, /<em>me \(you\)<\/em>/, 'the reader is "<handle> (you)"');
});

test('board: a row is a link only when the server sent an href; the tiebreak line only when the server sent a guess', () => {
  const h = html(M.Board, { rows: ROWS, boards: BOARDS, viewerId: 7, total: 3, locked: true });
  assert.deepEqual([...h.matchAll(/data-bracket-link[^>]*href="([^"]+)"/g)].map((m) => m[1]), ['/bracket/cfp/dana', '/bracket/cfp/me']);
  assert.deepEqual([...h.matchAll(/data-guess="1">Title guess ([^<]+)</g)].map((m) => m[1]), ['34-27 · 61', '31-24 · 55']);
  // BEFORE THE LOCK the server sends the reader's own guess and no hrefs but their own.
  const before = ROWS.map((r) => (r.userId === 7 ? { ...r, href: '/bracket/cfp' } : { ...r, guess: null, href: null }));
  const b = html(M.Board, { rows: before, boards: BOARDS, viewerId: 7, total: 3, locked: false });
  assert.deepEqual([...b.matchAll(/data-bracket-link[^>]*href="([^"]+)"/g)].map((m) => m[1]), ['/bracket/cfp']);
  assert.deepEqual([...b.matchAll(/data-guess="1">Title guess ([^<]+)</g)].map((m) => m[1]), ['31-24 · 55']);
  assert.doesNotMatch(b, /34-27/);
  assert.match(b, /hidden until the lock/);
  assert.match(html(M.Board, { rows: [], boards: BOARDS }), /No brackets in this contest yet/);
});

test('how: every number is generated from the shape, and the house never wins prizes', () => {
  const { rules, max, rounds } = M.rules(SHAPE, { lockLabel: 'Fri Dec 18 · 5:00 PM PT' });
  assert.equal(max, 2 * 10 + 20);
  assert.deepEqual(rounds.map((r) => [r.key, r.games, r.points]), [['first_round', 2, 10], ['final', 1, 20]]);
  const h = html(M.How, { shape: SHAPE, lockLabel: 'Fri Dec 18 · 5:00 PM PT' });
  assert.match(h, /Pick the winner of all 3 games/);
  assert.match(h, /most you can score is 40/);
  assert.match(h, /Picks lock Fri Dec 18 · 5:00 PM PT/);
  assert.match(h, /closest total \(31 \+ 24 = 55\)/);
  assert.match(h, /never win prizes/);
  assert.equal(rules.length, 8);
});

// THE TREE IS IN BRACKET ORDER (7 Dec review): every box sits beside the game it feeds, for any shape.
test('treeColumns: CFP and NCAA columns follow the feeders, title first-walked', async () => {
  const { treeColumns } = await import('./engine.js');
  const { cfpShape, ncaaShape } = await import('../../lib/bracketGame/shape.js');
  for (const shape of [cfpShape(), ncaaShape(64)]) {
    const cols = treeColumns(shape);
    cols.forEach((c, i) => assert.equal(c.length, shape.slots.filter((s) => s.round === i).length));
    for (let r = 1; r < cols.length; r += 1) {
      // the feeders of round r, in order, are exactly round r-1's column (games that feed it)
      const fed = cols[r].flatMap((s) => [s.a, s.b]).filter((x) => x?.from).map((x) => x.from);
      const prev = cols[r - 1].map((s) => s.id).filter((id) => fed.includes(id));
      assert.deepEqual(prev, fed);
    }
  }
  const cfp = treeColumns(cfpShape());
  assert.deepEqual(cfp[0].map((s) => s.id), ['R1-8v9', 'R1-5v12', 'R1-7v10', 'R1-6v11']);
  assert.deepEqual(cfp[1].map((s) => s.id), ['QF-1', 'QF-4', 'QF-2', 'QF-3']);
});

test('tree on the CFP shape: R1 4 -> QF 4 -> SF 2 -> title 1, each a column of the reader\'s winners with the matchup seeds', async () => {
  const { cfpShape } = await import('../../lib/bracketGame/shape.js');
  const { matchupSeeds, treeTag } = await import('./BracketTree.js');
  const shape = cfpShape();
  // 12 clubs, team id = 100 + seed; an UPSET bracket so no QF winner is its bye seed: 9, 12, 10, 11 win R1,
  // then the R1 winners win every quarter, 12 and 10 the semis, 12 the title.
  const teams = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [100 + i + 1, { name: `Club${i + 1}`, seed: i + 1 }]));
  const T = (seed) => 100 + seed;
  const picks = { 'R1-8v9': T(9), 'R1-5v12': T(12), 'R1-7v10': T(10), 'R1-6v11': T(11),
    'QF-1': T(9), 'QF-4': T(12), 'QF-2': T(10), 'QF-3': T(11), 'SF-14': T(12), 'SF-23': T(10), F: T(12) };
  const h = html(M.Tree, { shape, teams, picks, per: {}, champId: T(12) });
  const dom = new JSDOM(h).window.document;
  const col = (k) => [...dom.querySelectorAll(`.bk-col[data-round="${k}"] .bk-box`)].map((b) => b.querySelector('.full').textContent);
  assert.deepEqual(col('first_round'), ['9 Club9', '12 Club12', '10 Club10', '11 Club11']);
  assert.deepEqual(col('quarterfinal'), ['9 Club9', '12 Club12', '10 Club10', '11 Club11'], 'QF winners, not the bye seeds');
  assert.deepEqual(col('semifinal'), ['12 Club12', '10 Club10']);
  assert.deepEqual(col('final'), ['12 Club12']);
  const vs = (k) => [...dom.querySelectorAll(`.bk-col[data-round="${k}"] .bk-vs`)].map((b) => b.textContent);
  assert.deepEqual(vs('first_round'), ['8 v 9', '5 v 12', '7 v 10', '6 v 11']);
  assert.deepEqual(vs('quarterfinal'), ['1 v 9', '4 v 12', '2 v 10', '3 v 11']);
  assert.deepEqual(vs('semifinal'), ['9 v 12', '10 v 11']);
  assert.deepEqual(vs('final'), ['12 v 10']);
  assert.deepEqual([...dom.querySelectorAll('.bk-tree-hd span')].map((x) => x.textContent), ['R1 · 10', 'QF · 20', 'SF · 40', 'TITLE · 80']);
  assert.deepEqual(matchupSeeds(shape.slots.find((x) => x.id === 'QF-1'), {}, teams), [1, null]);
  assert.equal(treeTag({ key: 'round_of_32' }, 1, 6), 'R2', 'another shape: R<n>, TITLE last');
});

test('HELMETS: the scoreboard TeamMark wherever a team appears - tree boxes 18px, champion tile 28px, board CHAMP 18px', async () => {
  const { cfpShape } = await import('../../lib/bracketGame/shape.js');
  const shape = cfpShape();
  const ABBR = ['UGA', 'UTAH', 'ND', 'WAKE', 'TEX', 'TENN', 'MIA', 'BYU', 'IU', 'TTU', 'IOWA', 'BOIS'];
  const teams = Object.fromEntries(ABBR.map((a, i) => [300 + i + 1, { name: a, abbr: a, seed: i + 1, colors: { primary: '#111111', secondary: '#eeeeee' } }]));
  const picks = { 'R1-8v9': 308, 'R1-5v12': 305, 'R1-7v10': 307, 'R1-6v11': 306, 'QF-1': 301, 'QF-4': 304, 'QF-2': 302, 'QF-3': 303, 'SF-14': 301, 'SF-23': 302, F: 301 };
  const h = html(M.Tree, { shape, teams, picks, per: {}, champId: 301 });
  assert.equal((h.match(/class="bk-box[^"]*"[^>]*><span class="bk-bx"><span class="bk-mk" data-mark="[A-Z]+"><img[^>]*width="18"/g) ?? []).length, 11, 'every tree box, 18px');
  assert.match(h, /data-tile="champ">.*?<span class="bk-mk" data-mark="UGA"><img[^>]*src="\/headgear\/cfb\/UGA@1x\.webp"[^>]*width="28"/);
  // all twelve of the 2026 field have a CFB helmet (the list is lib/teams/headgear.js's)
  const { HEADGEAR } = await import('../../lib/teams/headgear.js');
  assert.deepEqual(ABBR.filter((a) => !HEADGEAR.cfb.has(a)), []);
  // board CHAMP column
  const b = html(M.Board, { rows: [{ handle: 'amy', rank: 1, points: 0, maxLeft: 280, champ: { name: 'Georgia', abbr: 'UGA', colors: null, out: false } },
    { handle: 'ben', rank: 1, points: 0, maxLeft: 80, champ: null }], boards: [] });
  assert.match(b, /class="ch"><span class="bk-mk" data-mark="UGA"><img[^>]*width="18"[^>]*\/><\/span>Georgia</);
  assert.match(b, /class="ch">–</, 'no champion, no mark');
  // a phone shows seed + stored abbreviation in a tree box (no mid-word break); 720px and up the full name
  assert.match(h, /<span class="full">6 TENN<\/span><span class="ab">6 TENN<\/span>/);
  const css = (await import('node:fs')).readFileSync(new URL('../../app/bracket/cfp/bracket.css', import.meta.url), 'utf8');
  assert.match(css, /\.bk-bx \.full \{ display: none; \}/);
  assert.match(css, /@media \(min-width: 720px\) \{[^}]*\}[^@]*\.bk-bx \.full \{ display: inline; \}\s*\.bk-bx \.ab \{ display: none; \}/);
  // a club with no helmet takes TeamMark's own fallback (its colours)
  const fb = html(M.Tree, { shape, teams: { ...teams, 301: { ...teams[301], abbr: 'ZZZ' } }, picks, per: {}, champId: 301 });
  assert.match(fb, /data-mark="ZZZ"><svg[^>]*data-teammark="circle"/);
});

// ---- 7 Dec 2026 (Derik, live as admin) -------------------------------------------------------------

test('THE REAL CONTEST NEVER SAYS PREVIEW: the board has no "not counted" lines, before or after the lock', () => {
  for (const locked of [false, true]) {
    const h = html(M.Board, { rows: [], boards: [], viewerId: 7, total: 4, locked, preview: true, adminOnly: true });
    assert.doesNotMatch(h, /preview|not counted|never count\./i, `locked=${locked}`);
    assert.match(h, /<small data-count="1">4 playing<\/small>/);
  }
});

test('PICKS | BRACKET: Picks while fewer than 11 are saved, Bracket once all 11 are; an explicit ?view wins', () => {
  const { viewFor } = M.vt;
  assert.equal(viewFor(0, 11), 'picks');
  assert.equal(viewFor(10, 11), 'picks', '10 of 11: still picking');
  assert.equal(viewFor(11, 11), 'bracket', 'complete: the bracket');
  assert.equal(viewFor(11, 11, 'picks'), 'picks', 'Edit picks from a complete bracket');
  assert.equal(viewFor(3, 11, 'bracket'), 'bracket', 'a partial bracket can be viewed');
  assert.equal(viewFor(3, 11, ['bracket', 'x']), 'bracket', 'a repeated param reads its first');
  assert.equal(viewFor(11, 11, 'nonsense'), 'bracket', 'an unknown view falls back to the default');
});

test('PICKS | BRACKET: two links, the current one marked; the pick page wires it and Edit picks returns to Picks', () => {
  const h = html(M.vt.default, { view: 'bracket' });
  assert.deepEqual([...h.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&')), ['/bracket/cfp?view=picks', '/bracket/cfp?view=bracket']);
  assert.match(h, /aria-current="page" data-view="bracket" href="[^"]+">Bracket</);
  assert.doesNotMatch(h, /aria-current="page" data-view="picks"/);
  assert.match(html(M.vt.default, { view: 'picks' }), /aria-current="page" data-view="picks" href="[^"]+">Picks</);
  const page = readFileSync(new URL('../../app/bracket/cfp/page.js', import.meta.url), 'utf8');
  assert.match(page, /viewFor\(made, total,/);
  assert.match(page, /loadTree\(g, contest, 'me', now, entryId\)/, 'the Bracket view is the reader\'s own tree, through the engine');
  assert.match(page, /editHref=\{data\.canEdit \? viewHref\('picks', entryId\) : null\}/, 'Edit picks goes back to Picks, and only while it can');
  assert.match(page, /made > 0/, 'no toggle before a pick is saved');
  const me = readFileSync(new URL('../../app/bracket/cfp/[handle]/page.js', import.meta.url), 'utf8');
  assert.match(me, /view=picks/, '/me Edit picks lands on Picks, not back on the tree');
  const css = readFileSync(new URL('../../app/bracket/cfp/bracket.css', import.meta.url), 'utf8');
  assert.match(css, /\.bk-vt \.bk-chip\[aria-current='page'\] \{ background: var\(--arcade-volt\)/, 'the current view wears the chosen chip');
});
