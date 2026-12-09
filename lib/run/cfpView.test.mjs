// lib/run/cfpView.test.mjs - The Run · CFP's screen rules, PURE (no query is
// made; the env is only needed because lib/db.js asserts DATABASE_URL at import).
//
// THE MUST-TESTS: the flag fails closed; another reader's pick is never in the
// live row before his team kicks off; the scoring card is the Weekly table's
// (proved by RETUNING the table, not by comparing a number to itself).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  runCfpOn, cfpAccess, datesLabel, roundStrip, addLabel, pickRows, maskSlot, liveRowsFrom,
  scoringCard, cfpRules, fiveSlots, statusOf, reasonLine, CFP_ROUND_UI,
} from './cfpView.js';
import { gameLine, slotFor, previewStrip, spanLabel, roundTitle } from './cfpView.js';
import { SCORING, RECEPTION_PTS } from '../fantasy/scoring.js';
import { runSport } from './sports.js';
import { REFUSAL_LINE } from './status.js';
import { cfpRunItem, PLAY_REGISTRY, listedGames } from '../games/playRegistry.js';

const NOW = new Date();
const H = 3_600_000;
const at = (ms) => new Date(NOW.getTime() + ms).toISOString();
const SPEC = runSport('cfb');

// ---- the flag ------------------------------------------------------------

test('RUN_CFP: only "on" opens; everything else is closed (fail closed)', () => {
  assert.equal(runCfpOn({ RUN_CFP: 'on' }), true);
  assert.equal(runCfpOn({ RUN_CFP: ' ON ' }), true);
  for (const v of [undefined, '', 'off', 'true', '1', 'yes']) assert.equal(runCfpOn({ RUN_CFP: v }), false, String(v));
});

test('cfpAccess: off -> 404 for the public, in for the admin, in for the house on a PREVIEW round only', () => {
  const off = {};
  const pv = { meta: { preview: true } };
  const real = { meta: {} };
  assert.deepEqual(cfpAccess({ env: off, userId: null, contest: pv }), { view: false, enter: false, mode: 'closed' });
  assert.equal(cfpAccess({ env: off, userId: 77, contest: pv }).view, false, 'a reader is out while it is off');
  assert.equal(cfpAccess({ env: off, userId: 1, contest: real }).mode, 'admin');
  assert.equal(cfpAccess({ env: off, userId: 1, contest: real }).enter, true);
  assert.equal(cfpAccess({ env: off, userId: 501, isHouse: true, contest: pv }).mode, 'preview');
  assert.equal(cfpAccess({ env: off, userId: 501, isHouse: true, contest: real }).view, false, 'the house is not in on a real round');
  assert.equal(cfpAccess({ env: off, userId: 501, isHouse: true, contest: null }).view, false);
  const on = { RUN_CFP: 'on' };
  assert.deepEqual(cfpAccess({ env: on, userId: null, contest: real }), { view: true, enter: false, mode: 'public' });
  assert.equal(cfpAccess({ env: on, userId: 77, contest: real }).enter, true);
});

test('the Games row is gated by RUN_CFP_LOBBY (3 Dec): open-by-link RUN_CFP alone lists nothing', async () => {
  const e = PLAY_REGISTRY.find((x) => x.key === 'cfb-run');
  assert.ok(e, 'registered');
  assert.equal(e.sport, 'cfb', 'it sits with the football games');
  assert.equal(e.href, '/run/cfp');
  assert.ok(!listedGames(PLAY_REGISTRY, {}).includes(e));
  assert.ok(!listedGames(PLAY_REGISTRY, { RUN_CFP: 'on' }).includes(e), 'open by link is not listed');
  assert.ok(listedGames(PLAY_REGISTRY, { RUN_CFP: 'on', RUN_CFP_LOBBY: 'on' }).includes(e));
  const prev = process.env.RUN_CFP;
  try {
    delete process.env.RUN_CFP;
    assert.equal(await e.read({ now: NOW, uid: null }), null, 'off: no state, so no row');
  } finally { if (prev === undefined) delete process.env.RUN_CFP; else process.env.RUN_CFP = prev; }
  const item = cfpRunItem(e, { contest: { meta: { label: 'First Round' }, settled: false }, next: { kickoffAt: at(5 * H) }, filled: 2, size: 6 }, { signedIn: true, now: NOW });
  assert.equal(item.title, 'The Run · CFP');
  assert.equal(item.status, '2 of 6 set');
  assert.equal(item.href, '/run/cfp');
  const out = cfpRunItem(e, { contest: { meta: { label: 'First Round' }, settled: false }, next: { kickoffAt: at(5 * H) }, filled: 0, size: 6 }, { signedIn: false, now: NOW });
  assert.match(out.status, /six a round/);
});

// ---- the strip -----------------------------------------------------------

test('datesLabel: ET days, runs within a month, " + " across', () => {
  assert.equal(datesLabel(['2026-12-19T01:00:00Z', '2026-12-19T20:00:00Z', '2026-12-20T01:00:00Z']), 'Dec 18-19');
  assert.equal(datesLabel(['2026-12-31T00:30:00Z', '2027-01-01T18:00:00Z']), 'Dec 30 + Jan 1');
  assert.equal(datesLabel(['2027-01-26T00:30:00Z']), 'Jan 25');
  assert.equal(datesLabel([]), null);
});

test('roundStrip: RD1 / QF / SEMIS / FINAL, real dates where staged, the calendar otherwise', () => {
  const s = roundStrip({ current: 'quarterfinal', done: ['first_round'], kickoffsByRound: { quarterfinal: ['2027-01-01T18:00:00Z'] } });
  assert.deepEqual(s.map((r) => r.short), ['RD1', 'QF', 'SEMIS', 'FINAL']);
  assert.deepEqual(s.map((r) => r.state), ['done', 'on', 'ahead', 'ahead']);
  assert.equal(s[1].dates, 'Jan 1', 'derived from the games');
  assert.equal(s[0].dates, CFP_ROUND_UI.first_round.fallback, 'falls back when no games');
  assert.deepEqual(s.map((r) => r.round), [...SPEC.rounds]);
});

// ---- the six + the picker ----------------------------------------------

test('addLabel: "+ Add a QB", "+ Add an RB", "+ Add a WR", "+ Add a FLEX" (twice)', () => {
  assert.deepEqual(SPEC.slots.map(addLabel), ['+ Add a QB', '+ Add an RB', '+ Add a WR', '+ Add a WR', '+ Add a FLEX', '+ Add a FLEX']);
  assert.equal(SPEC.rosterSize, 6);
  assert.deepEqual(SPEC.slots.filter((s) => SPEC.kindOf(s) === 'FLEX'), ['flex', 'flex2']);
});

const CLUBS = [
  { teamId: 10, abbr: 'OSU', seed: 5, bye: false, opponent: 'TEN' },
  { teamId: 11, abbr: 'TEN', seed: 12, bye: false, opponent: 'OSU' },
  { teamId: 12, abbr: 'UGA', seed: 6, bye: false, opponent: 'IU' },
  { teamId: 13, abbr: 'IU', seed: 11, bye: false, opponent: 'UGA' },
  { teamId: 1, abbr: 'ORE', seed: 1, bye: true },
];
const GAMES = [
  { matchId: '1', kickoffAt: at(-H), status: 'live', homeTeamId: 12, awayTeamId: 13 },
  { matchId: '2', kickoffAt: at(30 * H), status: 'scheduled', homeTeamId: 10, awayTeamId: 11 },
];
const P = (playerId, teamId, position, ppg, extra = {}) => ({ playerId: String(playerId), name: `Player ${playerId}`, short: `P. ${playerId}`, position, kind: position, teamId, team: CLUBS.find((c) => c.teamId === teamId).abbr, ppg, ...extra });
const POOL = { byClub: {
  10: [P(100, 10, 'QB', 24.1), P(101, 10, 'WR', 15.0, { status: 'q', statusNote: 'ankle' }), P(102, 10, 'WR', 12.0, { status: 'out', statusNote: 'knee' }),
    P(103, 10, 'RB', 11.0), P(104, 10, 'WR', 9.0)],
  11: [P(110, 11, 'QB', 18.0, { status: 'opted_out' }), P(111, 11, 'TE', 8.0)],
  12: [P(120, 12, 'QB', 21.0)],
  1: [P(200, 1, 'QB', 30.0)],
} };

test('pickRows: burned and in-your-five greyed with a tag; OUT / OPTED OUT refused with why; Q addable with its warning', () => {
  const lineup = { wr1: { playerId: '104', teamId: 10 } };
  const rows = pickRows(POOL, { slot: 'wr2', lineup, used: { 103: 'first_round' }, clubs: CLUBS, games: GAMES, now: NOW });
  const by = Object.fromEntries(rows.map((r) => [r.playerId, r]));
  assert.equal(by['104'].tag, 'In your six');
  assert.equal(by['104'].canAdd, false);
  assert.equal(by['101'].canAdd, true, 'Q is addable');
  assert.equal(by['101'].warning, 'Questionable · ankle');
  assert.equal(by['101'].badge.label, 'Q');
  assert.equal(by['102'].canAdd, false);
  assert.equal(by['102'].reason, 'player_out');
  assert.equal(by['102'].reasonLine, REFUSAL_LINE.player_out);
  assert.equal(by['102'].playing, false, '"Playing only" hides OUT');
  assert.equal(by['100'].eligible, false, 'a QB does not fit a WR slot');
  // The burn: used in RD1.
  const qb = pickRows(POOL, { slot: 'rb', lineup: {}, used: { 103: 'first_round' }, clubs: CLUBS, games: GAMES, now: NOW });
  const rb = qb.find((r) => r.playerId === '103');
  assert.equal(rb.tag, 'Used in RD1');
  assert.equal(rb.canAdd, false);
  assert.equal(rb.reason, 'used');
  // Kicked off: UGA's game is live.
  const q = pickRows(POOL, { slot: 'qb', lineup: {}, clubs: CLUBS, games: GAMES, now: NOW });
  const uga = q.find((r) => r.playerId === '120');
  assert.equal(uga.reason, 'game_started');
  assert.equal(uga.playing, false);
  const bye = q.find((r) => r.playerId === '200');
  assert.equal(bye.reason, 'club_has_bye');
  assert.equal(q.find((r) => r.playerId === '110').reason, 'player_opted_out');
  assert.equal(q.find((r) => r.playerId === '100').canAdd, true);
  assert.equal(q.find((r) => r.playerId === '100').seed, 5, 'the club seed when the row has none');
  assert.equal(q.find((r) => r.playerId === '100').kickoffAt, GAMES[1].kickoffAt);
});

test('pickRows: every row carries its game line - "vs OPP" at home, "@ OPP" away, TBD as gameLine reads it', () => {
  const rows = pickRows(POOL, { slot: null, lineup: {}, clubs: CLUBS, games: GAMES, now: NOW });
  const line = (id) => rows.find((r) => r.playerId === id).gameLine;
  const kick = GAMES[1].kickoffAt;
  assert.equal(line('100'), gameLine({ kickoffAt: kick, home: true, opponent: 'TEN' }), 'OSU is home in match 2');
  assert.match(line('100'), / \u00b7 vs TEN$/);
  assert.match(line('111'), / \u00b7 @ OSU$/, 'TEN is the away club');
  assert.match(line('100'), / (AM|PM) PT \u00b7 /);
  assert.doesNotMatch(line('100'), /PST|PDT/);
  const tbd = pickRows(POOL, { slot: null, lineup: {}, clubs: CLUBS, now: NOW,
    games: [{ matchId: '2', kickoffAt: kick, kickoffTbd: true, status: 'scheduled', homeTeamId: 10, awayTeamId: 11 }] });
  assert.match(tbd.find((r) => r.playerId === '100').gameLine, /\u00b7 TBD \u00b7 vs TEN$/);
});

test('FLEX TWICE: a second FLEX takes RB / WR / TE, never a QB; slotFor fills flex then flex2', () => {
  assert.equal(SPEC.eligible('flex2', P(1, 10, 'TE')), true);
  assert.equal(SPEC.eligible('flex2', P(1, 10, 'QB')), false);
  const lineup = { qb: { playerId: '1' }, rb: { playerId: '2' }, wr1: { playerId: '3' }, wr2: { playerId: '4' }, flex: { playerId: '5' } };
  assert.equal(slotFor(P(9, 10, 'WR', 5), lineup), 'flex2');
  assert.equal(slotFor(P(9, 10, 'WR', 5), { ...lineup, flex: undefined }), 'flex');
});

test('statusOf reads the pool\'s flat status and the nested one alike', () => {
  assert.deepEqual(statusOf({ status: 'q', statusNote: 'x' }), { status: 'q', note: 'x' });
  assert.deepEqual(statusOf({ status: { status: 'out', note: null } }), { status: 'out', note: null });
  assert.equal(statusOf({}), null);
});

test('fiveSlots: six rows in slot order, empty ones carry their add label, a picked Q carries its warning', () => {
  const view = { pool: POOL, slots: [{ slot: 'wr1', playerId: '101', teamId: 10, name: 'P. 101', team: 'OSU', locked: false, points: null }] };
  const s = fiveSlots(view);
  assert.deepEqual(s.map((x) => x.slot), [...SPEC.slots]);
  assert.equal(s[0].add, '+ Add a QB');
  assert.equal(s[2].badge.label, 'Q');
  assert.equal(s[2].warning, 'Questionable · ankle');
});

test('reasonLine names the round a player was burned in', () => {
  assert.equal(reasonLine({ reason: 'used', usedIn: 'quarterfinal' }), 'You used him in QF.');
  assert.equal(reasonLine('closed'), 'The Run · CFP is not open yet.');
});

// ---- the live round: privacy before the lock -----------------------------

test('maskSlot: another reader\'s unlocked pick carries NOTHING but "locked in"', () => {
  const s = { slot: 'qb', playerId: '100', teamId: 10, name: 'Secret Name', team: 'OSU', points: null, line: null, state: 'pending' };
  const hidden = maskSlot(s, { own: false, started: false });
  assert.deepEqual(hidden, { slot: 'qb', label: 'QB', state: 'locked_in', hidden: true });
  assert.equal(maskSlot(s, { own: true, started: false }).name, 'Secret Name', 'your own six is yours');
  assert.equal(maskSlot(s, { own: false, started: true }).name, 'Secret Name', 'shown once his team kicks off');
});

test('liveRowsFrom: ranks by round points; other readers\' not-kicked-off picks never leave the function', () => {
  const entries = [
    { userId: 7, handle: 'me', lineup: { qb: { playerId: '100', teamId: 10, name: 'Mine Ahead', team: 'OSU' } } },
    { userId: 8, handle: 'rival', lineup: {
      qb: { playerId: '120', teamId: 12, name: 'Rival Live', team: 'UGA' },
      wr1: { playerId: '101', teamId: 10, name: 'Rival Hidden', team: 'OSU' },
    } },
  ];
  const rows = [{ player_id: '120', match_id: 1, kickoff_at: GAMES[0].kickoffAt, source: 'bdl', pass_yds: 250, pass_td: 2 }];
  const out = liveRowsFrom({ entries, rows, games: GAMES, clubs: [], viewerId: 7, now: NOW });
  assert.deepEqual(out.map((r) => r.handle), ['rival', 'me']);
  const rival = out[0];
  assert.equal(rival.rank, 1);
  assert.equal(rival.points, 250 / SCORING.passYdsPerPt + 2 * SCORING.passTd);
  assert.equal(rival.playing, 1);
  assert.equal(rival.toGo, 1);
  const json = JSON.stringify(rival);
  assert.ok(!json.includes('Rival Hidden'), 'the unlocked name is not in the row');
  assert.ok(!json.includes('"101"'), 'nor the player id');
  assert.equal(rival.slots.find((s) => s.slot === 'wr1').state, 'locked_in');
  const liveQb = rival.slots.find((s) => s.slot === 'qb');
  assert.equal(liveQb.name, 'Rival Live');
  assert.equal(liveQb.live, true, 'live until the final source lands');
  const me = out[1];
  assert.equal(me.you, true);
  assert.equal(me.slots[0].name, 'Mine Ahead', 'my own unlocked pick is mine to see');
  // Final source: no longer live.
  const fin = liveRowsFrom({ entries: [entries[1]], rows: [{ ...rows[0], source: 'cfbd' }], games: GAMES, viewerId: 7, now: NOW });
  assert.equal(fin[0].slots[0].live, false);
});

// ---- how it works --------------------------------------------------------

test('THE SCORING CARD IS THE TABLE: retune lib/fantasy/scoring.js and the card follows', () => {
  const before = scoringCard();
  const keep = { passTd: SCORING.passTd, rushYdsPerPt: SCORING.rushYdsPerPt, ppr: RECEPTION_PTS.ppr };
  try {
    SCORING.passTd = keep.passTd + 3;
    SCORING.rushYdsPerPt = keep.rushYdsPerPt + 5;
    RECEPTION_PTS.ppr = keep.ppr + 0.5;
    const after = Object.fromEntries(scoringCard().map((r) => [r.key, r.value]));
    assert.equal(after.passTd, `+${keep.passTd + 3}`);
    assert.equal(after.rushYds, `1 per ${keep.rushYdsPerPt + 5}`);
    assert.equal(after.rec, `+${keep.ppr + 0.5}`);
  } finally {
    SCORING.passTd = keep.passTd; SCORING.rushYdsPerPt = keep.rushYdsPerPt; RECEPTION_PTS.ppr = keep.ppr;
  }
  assert.deepEqual(scoringCard(), before, 'restored');
  assert.deepEqual(before.map((r) => r.key), ['passYds', 'passTd', 'int', 'rushYds', 'rushTd', 'recYds', 'recTd', 'rec', 'fumbleLost']);
});

test('the rules, worded off the registry', () => {
  const r = cfpRules();
  assert.equal(r.length, 6);
  assert.match(r[5], /^Private leagues are members only\. House entries play only on the Sportsvyn board/, 'no house filler in a league (3 Dec)');
  assert.match(r[0], new RegExp(`^Pick ${SPEC.rosterSize} a round: QB, RB, WR, WR, FLEX, FLEX\\.`));
  assert.match(r[1], /Seeds 1-4/);
});

// THE FOOTER IS INSIDE .cfp (1 Dec): every CFP page renders <SiteFooter /> within
// the .cfp wrapper, so a bare `.cfp a` colour rule repainted the footer's links in
// navy ink on its dark ground. Link colour is scoped to the page content.
test('cfp.css never colours every link under .cfp (the site footer lives there)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../app/run/cfp/cfp.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /(^|[\s,}])\.cfp\s+a\s*[{,:]/m);
});

test('gameLine: Pacific day and clock across the UTC date boundary, home "vs", away "@"', () => {
  // 7:30 PM PST Sat Dec 19 is 03:30Z Sun Dec 20.
  assert.equal(gameLine({ kickoffAt: '2026-12-20T03:30:00Z', home: true, opponent: 'UGA' }), 'Sat Dec 19 · 7:30 PM PT · vs UGA');
  assert.equal(gameLine({ kickoffAt: '2026-12-19T20:30:00Z', home: false, opponent: 'OSU' }), 'Sat Dec 19 · 12:30 PM PT · @ OSU');
  // PDT in September: 12:00Z is 5:00 AM PT, still "PT".
  assert.equal(gameLine({ kickoffAt: '2026-09-05T12:00:00Z', home: true, opponent: 'X' }), 'Sat Sep 5 · 5:00 AM PT · vs X');
});

test('gameLine: TBD kickoff (flag or midnight-ET placeholder) reads TBD; no kickoff is null; zone is a parameter', () => {
  assert.equal(gameLine({ kickoffAt: '2026-12-19T05:00:00Z', tbd: true, home: true, opponent: 'UGA' }), 'Sat Dec 19 · TBD · vs UGA');
  assert.equal(gameLine({ kickoffAt: '2026-12-20T05:00:00Z', home: false, opponent: 'UGA' }), 'Sun Dec 20 · TBD · @ UGA', 'midnight ET placeholder keeps its ET day');
  assert.equal(gameLine({ kickoffAt: null, opponent: 'UGA' }), null);
  assert.equal(gameLine({ kickoffAt: '2026-12-20T03:30:00Z', home: true, opponent: 'UGA' }, { tz: 'America/New_York', tzLabel: 'ET' }), 'Sat Dec 19 · 10:30 PM ET · vs UGA');
  assert.equal(gameLine({ kickoffAt: '2026-12-20T03:30:00Z' }), 'Sat Dec 19 · 7:30 PM PT');
});

test('previewStrip (nfl-test-2wk): two preview rounds are their own strip, TEST RD 1 · Dec 3-7 / TEST RD 2 · Dec 10-14', () => {
  const rd1 = { id: 264, roundIndex: 1, label: 'TEST RD 1', settled: false,
    kickoffs: ['2026-12-04T01:15:00Z', '2026-12-06T18:00:00Z', '2026-12-08T01:15:00Z'] };
  const rd2 = { id: 263, roundIndex: 2, label: 'TEST RD 2', settled: false,
    kickoffs: ['2026-12-11T01:15:00Z', '2026-12-13T18:00:00Z', '2026-12-15T01:15:00Z'] };
  const s = previewStrip([rd2, rd1], { currentId: 264 });
  assert.deepEqual(s.map((r) => `${r.short} · ${r.dates} ${r.state}`), ['TEST RD 1 · Dec 3-7 on', 'TEST RD 2 · Dec 10-14 ahead']);
  const after = previewStrip([{ ...rd1, settled: true }, rd2], { currentId: 263 });
  assert.deepEqual(after.map((r) => r.state), ['done', 'on']);
  assert.equal(previewStrip([rd1], { currentId: 264 }), null, 'a lone preview round keeps the postseason strip');
  assert.equal(spanLabel(['2026-12-31T20:00:00Z', '2027-01-04T20:00:00Z']), 'Dec 31 - Jan 4');
  assert.equal(spanLabel([]), null);
});

test('pickRows: a preview run burn reads "Used in TEST RD 1" (the label, not a borrowed WC)', () => {
  const pool = { byClub: { 1: [{ playerId: 7, name: 'A Back', short: 'A. Back', position: 'RB', teamId: 1, team: 'KC' }] } };
  const rows = pickRows(pool, { used: { 7: 'TEST RD 1' }, clubs: [{ teamId: 1, abbr: 'KC' }], sport: 'nfl' });
  assert.equal(rows[0].tag, 'Used in TEST RD 1');
  assert.equal(rows[0].reasonLine, 'You used him in TEST RD 1.');
});

test('THE ROUND TITLE: a TEST round reads its own label ("TEST RD 1"), a real round its stage ("Wild Card")', () => {
  assert.equal(roundTitle({ meta: { round: 'wild_card', preview: true, label: 'TEST RD 1' } }, 'nfl'), 'TEST RD 1');
  assert.equal(roundTitle({ round: 'wild_card', label: 'TEST RD 1', preview: true }, 'nfl'), 'TEST RD 1', 'runView\'s contest shape');
  assert.equal(roundTitle({ meta: { round: 'wild_card' } }, 'nfl'), 'Wild Card');
  assert.equal(roundTitle({ round: 'wild_card', label: 'Board label', preview: false }, 'nfl'), 'Wild Card', 'a real round never takes the label');
  assert.equal(roundTitle({ meta: { round: 'quarterfinal' } }), 'Quarterfinal');
  assert.equal(roundTitle(null, 'nfl'), null);
});
