// components/bracketGame/bracketResults.test.mjs - The Run · CFP's Bracket tab, RENDERED: the tree in results mode
// (helmets, seeds, PT kickoffs, scores, BYE / OUT, the dot on a club in your six, tap -> the picker filtered to it),
// the Your-six strip under the round chips, and the picker's bye / out tags. The data is handed in (no database).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { install } from '../../lib/testing/nextResolve.mjs';
import { stubPath } from '../../lib/testing/stubDir.mjs';
install();

const F = (n) => stubPath(`__brres_${n}.mjs`);
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'next/link') return { url: pathToFileURL(F('link')).href, shortCircuit: true };
  if (spec === 'next/navigation') return { url: pathToFileURL(F('nav')).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runCfp')) return { url: pathToFileURL(F('action')).href, shortCircuit: true };
  return next(spec, ctx);
} });

let React, html, BracketResults, CfpFive, CfpPicker, RoundStrip, model, view, cfpShape;
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  writeFileSync(F('nav'), 'export function useRouter(){return {push(){},refresh(){}};}\nexport function redirect(){}\nexport function notFound(){}\n');
  writeFileSync(F('action'), 'export async function saveCfpPickAction(){return {ok:true};}\nexport async function clearCfpPickAction(){return {ok:true};}\nexport async function submitSixAction(){return {ok:true};}\n');
  React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  html = (C, props) => renderToStaticMarkup(React.createElement(C, props));
  BracketResults = (await import('./BracketResults.js')).default;
  CfpFive = (await import('../run/cfp/CfpFive.js')).default;
  CfpPicker = (await import('../run/cfp/CfpPicker.js')).default;
  RoundStrip = (await import('../run/cfp/CfpHead.js')).RoundStrip;
  model = await import('../../lib/run/cfpBracket.js');
  view = await import('../../lib/run/cfpView.js');
  ({ cfpShape } = await import('../../lib/bracketGame/shape.js'));
});
after(() => { for (const n of ['link', 'nav', 'action']) { try { unlinkSync(F(n)); } catch { /* already gone */ } } });

const ABBR = ['GA', 'UTAH', 'ND', 'WAKE', 'TEX', 'BYU', 'OSU', 'MIA', 'ALA', 'ORE', 'TENN', 'SMU'];
const SEEDS = ABBR.map((abbr, i) => ({ teamId: 100 + i + 1, seed: i + 1, abbr, name: abbr, colors: { primary: '#123456', secondary: '#abcdef' } }));
const T = (seed) => 100 + seed;
const g = (h, a, hs, as, extra = {}) => ({ home_team_id: T(h), away_team_id: T(a), home_score: hs, away_score: as, status: 'final', kickoff_at: '2026-12-19T20:30:00Z', tbd: false, bowl: null, ...extra });
const RD1 = [g(8, 9, 20, 24), g(5, 12, 31, 10), g(6, 11, 17, 21), g(7, 10, 28, 14)];

const draw = (m, { mine = [], selected = 'first_round' } = {}) => html(BracketResults, {
  shape: cfpShape(), rounds: m.rounds, byes: m.byes, mine, selected, hrefFor: (id) => `/run/cfp/pick?team=${id}`,
});

test('BEFORE RD 1: the tree draws from the seeds alone - no picks, no pick controls, PT kickoffs, byes greyed with their QF date', () => {
  const h = draw(model.bracketModel({ season: 2026, seeds: SEEDS, matches: [] }));
  for (const round of ['first_round', 'quarterfinal', 'semifinal', 'final']) assert.match(h, new RegExp(`data-round="${round}"`));
  assert.doesNotMatch(h, /<button|<input|data-edit-picks|Edit picks/, 'read-only: nothing to pick with');
  assert.equal([...h.matchAll(/data-slot="/g)].length, 11, 'eleven games');
  assert.match(h, /data-slot="R1-8v9"[^>]*data-status="tbd"/);
  assert.match(h, /Fri Dec 18 · 5:00 PM PT/);
  assert.doesNotMatch(h, /PST|PDT/);
  // the helmets (TeamMark through BkMark) on every known club
  assert.ok([...h.matchAll(/data-mark="/g)].length >= 12);
  // byes: four greyed cards, each "BYE · plays QF <date>"
  assert.equal([...h.matchAll(/data-side-state="bye"/g)].length, 4);
  assert.match(h, /data-bye-line="1">BYE · plays QF Jan 1</);
  assert.match(h, /data-bye-line="1">BYE · plays QF Dec 30</);
  // TBD sides say what they wait on
  assert.match(h, /Winner 8 v 9/);
  assert.equal([...h.matchAll(/data-out="1"/g)].length, 0, 'nobody is out yet');
  assert.doesNotMatch(h, /data-dot="1"/, 'no six, no dot');
});

test('AFTER RD 1: losers are dimmed and say OUT, the score is on the final game, the winner moved on', () => {
  const m = model.bracketModel({ season: 2026, seeds: SEEDS, matches: RD1 });
  const h = draw(m);
  assert.equal([...h.matchAll(/data-out="1">OUT</g)].length, 4);
  assert.match(h, /class="br-side out"[^>]*data-team="108"/, 'MIA (seed 8) lost to ALA');
  assert.match(h, /class="br-sc">24</);
  assert.match(h, /data-slot="R1-8v9"[^>]*data-status="final"/);
  // the winner of 8v9 now sits in QF-1 beside the 1 seed, and OUT clubs are only in their own Rd 1 game
  const at = h.indexOf('data-slot="QF-1"');
  const qf1 = h.slice(at, h.indexOf('data-when="1"', at));
  assert.match(qf1, /data-team="101"/);
  assert.match(qf1, /data-team="109"/);
  assert.doesNotMatch(qf1, /data-team="108"/);
});

test('THE DOT marks a club with a player in your six, in the games and on the bye list; tapping a club goes to the picker filtered to it', () => {
  const m = model.bracketModel({ season: 2026, seeds: SEEDS, matches: [] });
  const h = draw(m, { mine: [T(1), T(5)] });
  assert.equal([...h.matchAll(/data-dot="1"/g)].length, 3, 'GA twice (bye list + QF-1), TEX once');
  assert.match(h, /data-team="105"[^>]*data-mine="1"/);
  assert.doesNotMatch(h, /data-team="106"[^>]*data-mine="1"/);
  assert.match(h, /href="\/run\/cfp\/pick\?team=105"/);
  assert.match(h, /aria-label="You have a player here"/);
});

test('ROUND CHIPS are links to ?round= with the one in view marked; without hrefFor they stay plain (the NFL)', () => {
  const strip = ['first_round', 'quarterfinal', 'semifinal', 'final'].map((r, i) => ({ round: r, short: ['RD1', 'QF', 'SEMIS', 'FINAL'][i], dates: 'Dec 18-19', state: i === 0 ? 'on' : 'ahead' }));
  const h = html(RoundStrip, { strip, hrefFor: (r) => `/run/cfp?round=${r}`, selected: 'quarterfinal' });
  assert.match(h, /data-round="quarterfinal"[^>]*data-selected="1"[^>]*href="\/run\/cfp\?round=quarterfinal"/);
  assert.equal([...h.matchAll(/data-selected="1"/g)].length, 1);
  assert.equal([...html(RoundStrip, { strip }).matchAll(/<a /g)].length, 0);
});

test('YOUR SIX: ONE strip under the round chips, saying who plays and who has the bye, tapping through to the Bracket tab', () => {
  const m = model.bracketModel({ season: 2026, seeds: SEEDS, matches: [] });
  const strip = ['first_round', 'quarterfinal', 'semifinal', 'final'].map((r, i) => ({ round: r, short: ['RD1', 'QF', 'SEMIS', 'FINAL'][i], dates: 'x', state: 'ahead' }));
  const draw5 = (round, mm) => html(CfpFive, {
    strip, slots: [], boards: [], base: '/run/cfp',
    roundNav: { selected: round, hrefFor: (r) => `/run/cfp?round=${r}` },
    byeStrip: { text: model.roundStripText(mm, round).text, href: `/run/cfp/bracket?round=${round}` },
  });
  const rd1 = draw5('first_round', m);
  assert.equal([...rd1.matchAll(/data-bye-strip="1"/g)].length, 1, 'one strip');
  assert.match(rd1, /data-bye-strip="1" data-round="first_round"[^>]*><span>Playing Rd 1: 8 teams · Bye: GA, UTAH, ND, WAKE<\/span>/);
  assert.match(rd1, /href="\/run\/cfp\/bracket\?round=first_round"/);
  assert.ok(rd1.indexOf('class="cf-strip"') < rd1.indexOf('data-bye-strip'), 'under the round chips');
  // it changes per chip, and after Rd 1 says who is alive
  assert.match(draw5('quarterfinal', m), /Playing QF: 4 teams so far \(4 still to be decided\)/);
  const after1 = model.bracketModel({ season: 2026, seeds: SEEDS, matches: RD1 });
  assert.match(draw5('first_round', after1), /<span>Rd 1 played · Alive: 8 teams<\/span>/);
  // no strip when there is none (the NFL, or no bracket)
  assert.doesNotMatch(html(CfpFive, { strip, slots: [], boards: [], base: '/run/nfl' }), /data-bye-strip/);
});

test('THE PLAYER LIST: Playing only ON hides bye / out players, OFF shows them tagged and greyed LAST; a club chip opens filtered to it (?team=)', () => {
  const P = (id, seed, pos, ppg) => ({ playerId: String(id), name: `P ${id}`, short: `P ${id}`, position: pos, kind: pos, teamId: T(seed), team: ABBR[seed - 1], seed, ppg, status: 'active' });
  const clubs = SEEDS.map((s) => ({ teamId: s.teamId, abbr: s.abbr, seed: s.seed, bye: s.seed <= 4 }));
  const rows = view.pickRows({ byClub: { [T(5)]: [P(1, 5, 'WR', 18)], [T(1)]: [P(4, 1, 'WR', 30)], [T(6)]: [P(5, 6, 'WR', 9)] } },
    { slot: 'wr1', clubs, games: [], now: new Date('2026-12-10T00:00:00Z'), sport: 'cfb', off: new Map([[String(T(1)), 'bye']]), offName: 'Rd 1' });
  const teams = [{ teamId: T(5), abbr: 'TEX', seed: 5 }, { teamId: T(6), abbr: 'BYU', seed: 6 }, { teamId: T(1), abbr: 'GA', seed: 1, off: 'bye' }];
  const picker = (extra = {}) => html(CfpPicker, { rows, contestId: 9, slot: 'wr1', slotLabel: 'WR', teams, days: [], offName: 'Rd 1', canEnter: true, ...extra });
  // Playing only ON (the default): bye players are HIDDEN entirely
  const on = picker();
  assert.match(on, /type="checkbox"[^>]*checked=""/);
  assert.match(on, /data-player="1"/);
  assert.doesNotMatch(on, /data-player="4"/, 'the bye player is hidden');
  assert.doesNotMatch(on, /cf-tag">Bye in Rd 1/);
  // Playing only OFF: shown, tagged, greyed, last
  const h = picker({ initialTeam: T(1) });
  assert.doesNotMatch(h, /type="checkbox"[^>]*checked=""/, 'a bye club opened from the bracket starts with the toggle off');
  assert.match(h, /class="cf-prow gone off" data-player="4" data-off="bye"[^>]*data-tag="Bye in Rd 1"/);
  assert.match(h, /<span class="cf-tag">Bye in Rd 1<\/span>/);
  assert.match(h, /<optgroup label="Bye in Rd 1" data-group="bye"><option value="101" selected="">GA \u00b7 1<\/option>/);
  const rowsAll = view.pickRows({ byClub: { [T(5)]: [P(1, 5, 'WR', 18)], [T(1)]: [P(4, 1, 'WR', 30)], [T(6)]: [P(5, 6, 'WR', 9)] } },
    { slot: 'wr1', clubs, games: [], now: new Date('2026-12-10T00:00:00Z'), sport: 'cfb', off: new Map([[String(T(1)), 'bye']]), offName: 'Rd 1' });
  assert.equal(rowsAll[rowsAll.length - 1].playerId, '4', 'sorted last');
  // tapping a club on the Bracket tab opens the list on that club
  const one = picker({ initialTeam: T(5) });
  assert.match(one, /data-player="1"/);
  assert.doesNotMatch(one, /data-player="4"/);
  assert.doesNotMatch(one, /data-player="5"/);
  assert.match(one, /<option value="105" selected="">TEX/, 'the dropdown opens on the club');
});
