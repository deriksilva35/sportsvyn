// components/bracketGame/bracketScreens.test.mjs - The Bracket · CFP's read-only screens, RENDERED:
// the head, the tree (colours by state, hidden panel), the board (links only when the server sent one,
// the tiebreak line only when the server sent it, house rows) and the rules (generated from the shape).
// The shape here is a hand-rolled 4-team bracket on purpose: these components know no "CFP" and no "12".

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync } from 'node:fs';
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
});
after(() => { for (const n of ['link', 'nav', 'leagueAction']) { try { unlinkSync(F(n)); } catch { /* gone */ } } });

const SHAPE = {
  key: 'mini',
  rounds: [{ key: 'first_round', label: 'Semifinal', short: 'SF', points: 10 }, { key: 'final', label: 'Final', short: 'F', points: 20 }],
  slots: [
    { id: 'S1', round: 'first_round', a: { seed: 1 }, b: { seed: 4 } },
    { id: 'S2', round: 'first_round', a: { seed: 2 }, b: { seed: 3 } },
    { id: 'F', round: 'final', a: { from: 'S1' }, b: { from: 'S2' } },
  ],
};
const TEAMS = { 11: { name: 'Georgia', seed: 1 }, 12: { name: 'Utah', seed: 2 }, 13: { name: 'Texas', seed: 3 }, 14: { name: 'Miami', seed: 4 } };

test('head: the pill, the title and three tabs; PREVIEW only when asked', () => {
  const h = html(M.Head, { tab: 'board', title: 'BOARD' });
  assert.match(h, /THE BRACKET · CFP/);
  assert.deepEqual([...h.matchAll(/class="cf-tab[^"]*"[^>]*href="([^"]+)"/g)].map((m) => m[1]), ['/bracket/cfp', '/bracket/cfp/board', '/bracket/cfp/how']);
  assert.match(h, /class="cf-tab on"[^>]*>Board</);
  assert.doesNotMatch(h, /PREVIEW/);
  assert.match(html(M.Head, { title: 'X', preview: true }), /data-preview="1">PREVIEW</);
});

test('tree: green right, red struck wrong, red dead, grey open - by the engine verdict, never recomputed', () => {
  const h = html(M.Tree, {
    shape: SHAPE, teams: TEAMS, picks: { S1: 11, S2: 13, F: 11 },
    per: { S1: 'right', S2: 'wrong', F: 'open' }, points: 10, maxLeft: 30, champId: 11, editHref: '/bracket/cfp',
  });
  assert.match(h, /data-slot="S1" data-state="right"/);
  assert.match(h, /data-slot="S2" data-state="wrong"/);
  assert.match(h, /data-slot="F" data-state="open"/);
  assert.match(h, /class="bk-box wrong"[^>]*>3 Texas</);
  assert.match(h, /data-tile="points"><div class="l">POINTS<\/div><b>10</);
  assert.match(h, /data-tile="maxleft"><div class="l">MAX LEFT<\/div><b>30</);
  assert.match(h, /<div class="l">CHAMP<\/div><b>GEORGIA</);
  assert.match(h, /First round · 10/); assert.match(h, /Title · 20/);
  assert.match(h, /data-edit-picks="1"/, 'own bracket before the lock: the Edit picks link');
  assert.match(h, /still alive/);
  // A dead champion is red and struck in the tile; an unpicked slot is a dash.
  const dead = html(M.Tree, { shape: SHAPE, teams: TEAMS, picks: { S1: 14 }, per: { S1: 'wrong', F: 'dead' }, champId: 14 });
  assert.match(dead, /bk-tile champ out/);
  assert.match(dead, /data-slot="F" data-state="empty">–</);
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
  assert.match(h, /<span>#<\/span><span>PLAYER<\/span><span>CHAMP<\/span>/);
  assert.match(h, /<em>The_Chalk<small> · house<\/small><\/em>/);
  assert.match(h, /class="ch out">Utah</, 'an eliminated champ is struck red');
  assert.match(h, /class="ch">Georgia</);
  assert.match(h, /<em>You<\/em>/, 'the reader is "You"');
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
  assert.match(html(M.Board, { rows: [], boards: BOARDS }), /Nobody has a full bracket yet/);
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
