// lib/run/nflScoring.test.mjs - The Run · NFL's engine rules, PURE.
//   - THE PPR PARITY: the same box row scores the same points in The Run as in the Weekly
//     (lib/weekly/settle.js poolWithScores -> fantasyPoints(toStatLine(row), 'ppr'))
//   - the registry entry: six slots, no cap, no DNF, burn on kickoff, settle after 14 days
//   - the club lock, the bye, the burn, the swap rule (lib/run/rules.js refuseReason, sport 'nfl')
//   - the lines reader's pure half: unmapped rows dropped and counted; the stats gate
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSport, RUN_SPORTS, seasonNowFor, roundOfFor, weekOfFor } from './sports.js';
import { nflStatLine, nflLineScore, footballLineText } from './football.js';
import { toStatLine } from '../fantasy/playerStats.js';
import { fantasyPoints } from '../fantasy/scoring.js';
import { poolWithScores } from '../weekly/settle.js';
import { scoreRoster } from './settle.js';
import { refuseReason, rosterState, clubLockAt, clubStarted } from './rules.js';
import { burnedFrom, startedClubsOf } from './pool.js';
import { pickNflLines, statsGateFrom, NFL_COLS } from './lines.js';
import { aliveClubs, clubPoolRows } from './footballPool.js';
import { pickRows, cfpAccess, cfpShort, cfpRules, reasonLine, roundStrip } from './cfpView.js';
import { PLAY_REGISTRY, listedGames, nflRunItem } from '../games/playRegistry.js';
import { footballFlagOn, screenOf, isFootballSport } from './footballScreens.js';

// A BDL box row, as nfl_player_game_stats holds it. Every column the scorer reads is in one of these.
const ROWS = [
  { name: 'qb', row: { pass_cmp: 24, pass_att: 33, pass_yds: 312, pass_td: 3, pass_int: 1, rush_att: 4, rush_yds: 21, rush_td: 1, fumbles_lost: 1 } },
  { name: 'rb', row: { rush_att: 22, rush_yds: 118, rush_td: 1, tgt: 5, rec: 4, rec_yds: 31, rec_td: 0, fumbles_lost: 0 } },
  { name: 'wr', row: { tgt: 12, rec: 9, rec_yds: 141, rec_td: 2 } },
  { name: 'te nulls', row: { tgt: 3, rec: 2, rec_yds: 17, rec_td: null, rush_att: null, fumbles_lost: null } },
  { name: 'k (never in a five, but the mapping is the Weekly\'s)', row: { fgm: 3, fga: 4, fg_long: 51, xp: 2 } },
  { name: 'nothing', row: {} },
  { name: 'driver numerics', row: { pass_yds: '287', pass_td: '2', rec: '0' } },
];

test('PPR PARITY: nflStatLine IS toStatLine, column for column, and so is the points', () => {
  for (const { name, row } of ROWS) {
    assert.deepEqual(nflStatLine(row), toStatLine(row), `${name}: the stat line`);
    const weekly = fantasyPoints(toStatLine(row), 'ppr');
    assert.equal(nflLineScore('qb', row), weekly, `${name}: points`);
    assert.equal(runSport('nfl').scorer.lineScore('wr1', row), weekly, `${name}: the registry's scorer`);
  }
  // a known line, by hand: 312/25 = 12.48, 3 TD x 4, -2 INT... (the table is the Weekly's, so only the total is pinned)
  assert.equal(nflLineScore('qb', ROWS[0].row), fantasyPoints({ passYds: 312, passTd: 3, int: 1, rushYds: 21, rushTd: 1, fumblesLost: 1 }, 'ppr'));
  assert.equal(nflLineScore('wr1', ROWS[2].row), 9 + 14.1 + 12, '9 rec (PPR) + 141 yds + 2 TD');
  // every column in the lines reader's list is a column the mapping reads (nothing silently unscored)
  for (const col of NFL_COLS) {
    const line = nflStatLine({ [col]: 7 });
    assert.ok(Object.values(line).some((v) => v === 7), `${col} reaches the stat line`);
  }
});

test('PPR PARITY, THROUGH THE WEEKLY\'S OWN SCORER: the same rows give the Weekly\'s points, summed over games', () => {
  // poolWithScores adds a player's rows (a corrected duplicate adds); The Run sums a round's games the same way
  const rows = [
    { id: 11, pass_yds: 250, pass_td: 2, pass_int: 1 },
    { id: 11, pass_yds: 100, pass_td: 1 },
    { id: 12, rec: 6, rec_yds: 80, rec_td: 1 },
  ];
  const weekly = poolWithScores([{ id: 11, name: 'A' }, { id: 12, name: 'B' }], rows);
  const lineup = { qb: { playerId: '11', teamId: 1, kind: 'QB' }, wr1: { playerId: '12', teamId: 1, kind: 'WR' } };
  const run = scoreRoster(lineup, rows.map((r, i) => ({ ...r, match_id: 9 + i, player_id: String(r.id), source: 'nfl' })),
    [{ teamId: 1, abbr: 'KC', alive: true, gamesPlayed: 1 }], { sport: 'nfl' });
  assert.equal(run.slots.find((s) => s.slot === 'qb').points, weekly.find((p) => p.id === 11).points);
  assert.equal(run.slots.find((s) => s.slot === 'wr1').points, weekly.find((p) => p.id === 12).points);
  assert.equal(run.slots.find((s) => s.slot === 'qb').source, 'nfl');
  assert.equal(run.slots.length, 6);
});

test('THE LINE TEXT reads NFL columns (rush_att, fumbles_lost) as the CFP\'s reads rush_car / fum_lost', () => {
  assert.equal(footballLineText('qb', [{ pass_cmp: 20, pass_att: 30, pass_yds: 250, pass_td: 2, pass_int: 1, rush_att: 5, rush_yds: 30 }]),
    '20/30 250 pass · 5-30 rush · 2 TD · 1 INT');
  assert.equal(footballLineText('wr1', [{ rec: 6, rec_yds: 80, rec_td: 1, fumbles_lost: 1 }]), '6-80 rec · 1 TD · 1 FL');
  assert.equal(footballLineText('wr1', [{ rec: 6, rec_yds: 80, fum_lost: 1 }]), '6-80 rec · 1 FL', 'the CFP\'s column names still read');
});

test('THE NFL ENTRY: six slots, no cap, no DNF, burn on kickoff, settle after 14 days, houses file', () => {
  assert.ok(RUN_SPORTS.includes('nfl'));
  const nfl = runSport('nfl');
  assert.equal(nfl.league, 'nfl');
  // THE NFL'S SIX (3 Dec): the CFP's with its second WR a TE-only slot; the CFP keeps two WRs.
  assert.deepEqual(nfl.slots, ['qb', 'rb', 'wr1', 'te', 'flex', 'flex2']);
  assert.deepEqual(runSport('cfb').slots, ['qb', 'rb', 'wr1', 'wr2', 'flex', 'flex2']);
  assert.equal(nfl.eligible('te', { position: 'TE' }), true);
  for (const pos of ['QB', 'RB', 'WR']) assert.equal(nfl.eligible('te', { position: pos }), false, `te refuses ${pos}`);
  assert.equal(nfl.rosterSize, 6);
  assert.equal(nfl.maxPerClub, null);
  assert.equal(nfl.dnf, false);
  assert.equal(nfl.burnOnKickoff, true);
  assert.equal(nfl.settleDays, 14);
  assert.equal(nfl.houseFiles, true);
  assert.equal(nfl.statsGate, true);
  assert.equal(nfl.bestOf('wild_card'), 1);
  assert.equal(nfl.bestOf('divisional'), 1);
  assert.equal(nfl.bestOf('regular'), null);
  assert.deepEqual(nfl.gamesInRound, { wild_card: 6, divisional: 4, conference: 2, super_bowl: 1 });
  assert.equal(nfl.eligible('flex', { position: 'TE' }), true);
  for (const pos of ['RB', 'WR', 'TE']) assert.equal(nfl.eligible('flex2', { position: pos }), true, `flex2 takes ${pos}`);
  assert.equal(nfl.eligible('flex2', { position: 'QB' }), false);
  assert.equal(nfl.eligible('rb', { position: 'TE' }), false);
  assert.equal(nfl.eligible('qb', { position: 'QB' }), true);
  // rounds are weeks 1-4
  assert.deepEqual([1, 2, 3, 4].map((w) => roundOfFor('nfl', w)), ['wild_card', 'divisional', 'conference', 'super_bowl']);
  assert.equal(weekOfFor('nfl', 'super_bowl'), 4);
  assert.equal(nfl.stageLabel.super_bowl, 'Super Bowl LXI');
});

test('SEASON: Jan-Feb games are season 2026 (the existing non-mlb rule), December is 2026 too', () => {
  for (const d of ['2027-01-16T21:30:00Z', '2027-01-31T20:00:00Z', '2027-02-14T23:30:00Z', '2026-12-10T01:15:00Z']) {
    assert.equal(seasonNowFor('nfl', new Date(d)), 2026, d);
  }
  assert.equal(seasonNowFor('mlb', new Date('2027-01-16T21:30:00Z')), 2027, 'baseball is untouched');
});

// ---- the rules, NFL-shaped -------------------------------------------------------------------
const H = 3_600_000;
const NOW = new Date('2027-01-16T12:00:00Z');
const at = (h) => new Date(NOW.getTime() + h * H).toISOString();
const board = { clubs: [
  { teamId: 1, abbr: 'DEN', seed: 1, bye: true },
  { teamId: 2, abbr: 'LAC', seed: 7, bye: false, opponent: 'HOU' }, { teamId: 3, abbr: 'HOU', seed: 2, bye: false, opponent: 'LAC' },
  { teamId: 4, abbr: 'BUF', seed: 3, bye: false, opponent: 'JAX' }, { teamId: 5, abbr: 'JAX', seed: 6, bye: false, opponent: 'BUF' },
] };
const games = [
  { matchId: 1, homeTeamId: 3, awayTeamId: 2, kickoffAt: at(-1), status: 'live' },     // LAC / HOU have kicked off
  { matchId: 2, homeTeamId: 4, awayTeamId: 5, kickoffAt: at(5), status: 'scheduled' },
];
const P = (id, teamId, position) => ({ playerId: String(id), teamId, kind: position, position });

test('BYE: the 1 seed is on the board and not in the round; CLUB LOCK: only the club that kicked off is sealed', () => {
  const opts = { board, now: NOW, games, sport: 'nfl' };
  assert.equal(refuseReason({}, 'qb', P(1, 1, 'QB'), opts), 'club_has_bye');
  assert.equal(refuseReason({}, 'qb', P(2, 3, 'QB'), opts), 'game_started', 'HOU has kicked off');
  assert.equal(refuseReason({}, 'qb', P(3, 4, 'QB'), opts), null, 'BUF has not');
  assert.equal(refuseReason({}, 'qb', P(4, 99, 'QB'), opts), 'club_not_alive');
  // the sealed slot cannot be swapped
  assert.equal(refuseReason({ qb: P(2, 3, 'QB') }, 'qb', P(3, 4, 'QB'), opts), 'game_started');
  // no per-club cap: five from BUF is legal (the Super Bowl has two clubs)
  const four = { qb: P(10, 4, 'QB'), rb: P(11, 4, 'RB'), wr1: P(12, 4, 'WR'), te: P(13, 4, 'TE') };
  assert.equal(refuseReason(four, 'flex', P(14, 4, 'TE'), opts), null);
  // the TE slot is TE only, and the old 'wr2' is not an NFL slot at all
  assert.equal(refuseReason({}, 'te', P(15, 4, 'WR'), opts), 'wrong_kind');
  assert.equal(refuseReason({}, 'wr2', P(15, 4, 'WR'), opts), 'bad_slot');
  // the burn and the wrong slot
  assert.equal(refuseReason({}, 'qb', P(3, 4, 'QB'), { ...opts, used: new Map([['3', 'wild_card']]) }), 'used');
  assert.equal(refuseReason({}, 'rb', P(3, 4, 'QB'), opts), 'wrong_kind');
  assert.equal(clubLockAt(4, { games }), new Date(at(5)).getTime());
  assert.equal(clubStarted(3, NOW, { games }), true);
  // an empty five at the end is 'short' on 0, never a DNF round
  assert.equal(rosterState({}, { final: true, sport: 'nfl' }).state, 'short');
  assert.equal(rosterState({}, { final: true, sport: 'nfl' }).dnfSlots, 6);
});

test('THE BURN is at KICKOFF: a pick whose club has not kicked off is not yet spent; one that has, is', () => {
  const row = (settled, lineup) => ({ contest_id: 7, round: 'wild_card', week: 1, lineup, settled, match_ids: [1, 2] });
  const lineup = { qb: P(2, 3, 'QB'), rb: P(3, 4, 'RB') };
  const started = startedClubsOf(row(false, lineup), games, NOW);
  assert.deepEqual([...started], ['3'], 'HOU kicked off, BUF did not');
  const burned = burnedFrom([row(false, lineup)], new Map(), { slots: runSport('nfl').slots, startedBy: new Map([['7', started]]) });
  assert.deepEqual([...burned.keys()], ['2']);
  // settled: both burn
  const after = burnedFrom([row(true, lineup)], new Map(), { slots: runSport('nfl').slots, startedBy: new Map() });
  assert.deepEqual([...after.keys()].sort(), ['2', '3']);
});

test('THE POOL: alive clubs only (no 1 seed), ranked by the Weekly\'s PPR per game', () => {
  const contest = { sport: 'nfl', meta: { round: 'wild_card' }, board: board.clubs };
  assert.deepEqual(aliveClubs(contest).map((c) => c.abbr).sort(), ['BUF', 'HOU', 'JAX', 'LAC']);
  const score = (r) => fantasyPoints(nflStatLine(r), 'ppr');
  const players = [
    { id: 1, full_name: 'Josh Allen', pos: 'QB', games: 2, pass_yds: 500, pass_td: 4, rush_att: 10, rush_yds: 60 },
    { id: 2, full_name: 'Mitch Trubisky', pos: 'QB', games: 1, pass_yds: 100 },
    { id: 3, full_name: 'James Cook', pos: 'RB', games: 2, rush_att: 40, rush_yds: 200, rush_td: 2, rec: 6, rec_yds: 40, fumbles_lost: 1 },
    { id: 4, full_name: 'No Games', pos: 'WR', games: 0 },
  ];
  const rows = clubPoolRows(players, { teamId: 4, abbr: 'BUF', seed: 3, opponent: 'JAX' }, { score });
  const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(byName['Josh Allen'].ppg, Math.round((fantasyPoints({ passYds: 500, passTd: 4, rushYds: 60 }, 'ppr') / 2) * 10) / 10);
  assert.equal(byName['James Cook'].ppg, Math.round((fantasyPoints({ rushYds: 200, rushTd: 2, rec: 6, recYds: 40, fumblesLost: 1 }, 'ppr') / 2) * 10) / 10,
    'rush_att / fumbles_lost are NFL columns and reach the scorer');
  assert.equal(byName['No Games'], undefined, 'a player with no offensive game is not in the pool');
  assert.equal(byName['Josh Allen'].seed, 3);
  assert.equal(byName['Josh Allen'].opponent, 'JAX');
  assert.deepEqual(rows.filter((r) => r.position === 'QB').map((r) => r.depth), [1, 2]);
});

test('THE LINES READER: a box row with no players row is dropped and counted, never scored to a guess', () => {
  const { rows, unmapped } = pickNflLines([
    { match_id: 1, player_id: 100, rec: 5 }, { match_id: 1, player_id: null, rec: 9 }, { match_id: 2, player_id: 101, pass_yds: 250 },
  ]);
  assert.equal(unmapped, 1);
  assert.deepEqual(rows.map((r) => [r.player_id, r.source]), [['100', 'nfl'], ['101', 'nfl']]);
});

test('THE STATS GATE: every match needs box rows; a final with none holds the round', () => {
  assert.deepEqual(statsGateFrom([1, 2, 3], [1, 2, 3]), { ok: true, missing: [] });
  assert.deepEqual(statsGateFrom([1, 2, 3], [1, 3]), { ok: false, missing: [2] });
});

test('THE SCREENS\' WORDS for the NFL: the strip reads WC / DIV / CONF / SB LXI, the rules say one seed, the door has its own flag', () => {
  const strip = roundStrip({ current: 'divisional', done: ['wild_card'], sport: 'nfl', kickoffsByRound: {} });
  assert.deepEqual(strip.map((r) => r.short), ['WC', 'DIV', 'CONF', 'SB LXI']);
  assert.deepEqual(strip.map((r) => r.state), ['done', 'on', 'ahead', 'ahead']);
  assert.deepEqual(strip.map((r) => r.dates), ['Jan 16-18', 'Jan 23-24', 'Jan 31', 'Feb 14'], 'the published calendar, until the games are staged');
  assert.deepEqual(strip.map((r) => r.label), ['Wild Card', 'Divisional', 'Conference Championship', 'Super Bowl LXI']);
  // the real games' dates win over the calendar
  const real = roundStrip({ sport: 'nfl', kickoffsByRound: { wild_card: ['2027-01-16T21:30:00Z', '2027-01-17T18:00:00Z', '2027-01-18T01:15:00Z'] } });
  assert.equal(real[0].dates, 'Jan 16-17', 'ET days: the late game stays on the 17th');
  assert.equal(cfpShort('super_bowl', 'nfl'), 'SB LXI');
  assert.equal(cfpShort('first_round'), 'RD1', 'the CFP default is untouched');
  assert.match(cfpRules('nfl')[1], /The 1 seed in each conference has a first-round bye/);
  assert.match(cfpRules('nfl')[3], /postseason/);
  assert.match(cfpRules()[1], /Seeds 1-4/);
  assert.equal(reasonLine('closed', { sport: 'nfl' }), 'The Run · NFL is not open yet.');
  assert.equal(reasonLine('closed'), 'The Run · CFP is not open yet.');
  assert.equal(reasonLine('used', { usedIn: 'wild_card', sport: 'nfl' }), 'You used him in WC.');
  assert.match(reasonLine('club_has_bye', { sport: 'nfl' }), /1 seed in each conference/);
});

test('THE DOOR: RUN_NFL and RUN_CFP are independent, fail closed; off = admin + house on a preview round only', () => {
  const nfl = { sport: 'nfl' };
  assert.equal(cfpAccess({ env: { RUN_NFL: 'on' }, userId: 5, ...nfl }).mode, 'public');
  assert.equal(cfpAccess({ env: { RUN_NFL: 'on' }, userId: null, ...nfl }).enter, false, 'signed out may look, not enter');
  assert.equal(cfpAccess({ env: { RUN_CFP: 'on' }, userId: 5, ...nfl }).mode, 'closed', 'the CFP flag does not open the NFL');
  assert.equal(cfpAccess({ env: { RUN_NFL: 'on' }, userId: 5 }).mode, 'closed', 'and the NFL flag does not open the CFP');
  for (const v of [undefined, '', 'off', 'true', '1', 'yes']) {
    assert.deepEqual(cfpAccess({ env: { RUN_NFL: v }, userId: 5, ...nfl }), { view: false, enter: false, mode: 'closed' }, String(v));
  }
  // the contest's own sport picks the flag when none is passed
  assert.equal(cfpAccess({ env: { RUN_NFL: ' ON ' }, userId: 5, contest: { sport: 'nfl' } }).mode, 'public');
  // a house persona on a PREVIEW round is let in with the flag off
  assert.equal(cfpAccess({ env: {}, userId: 5, isHouse: true, contest: { sport: 'nfl', meta: { preview: true } } }).mode, 'preview');
  assert.equal(cfpAccess({ env: {}, userId: 5, isHouse: true, contest: { sport: 'nfl', meta: {} } }).mode, 'closed');
});

test('THE PICKER: pickRows for an NFL round names the NFL\'s refusals and tags a burned player with his round', () => {
  const pool = { byClub: {
    1: [{ playerId: '1', name: 'Bye QB', short: 'B. QB', position: 'QB', kind: 'QB', teamId: 1, team: 'DEN', ppg: 20 }],
    4: [{ playerId: '3', name: 'Josh Allen', short: 'J. Allen', position: 'QB', kind: 'QB', teamId: 4, team: 'BUF', ppg: 25, seed: 3 }],
    5: [{ playerId: '5', name: 'Used QB', short: 'U. QB', position: 'QB', kind: 'QB', teamId: 5, team: 'JAX', ppg: 15 }],
  } };
  const rows = pickRows(pool, { slot: 'qb', clubs: board.clubs, games, now: NOW, sport: 'nfl', used: { 5: 'wild_card' } });
  const by = Object.fromEntries(rows.map((r) => [r.playerId, r]));
  assert.equal(by['1'].reason, 'club_has_bye');
  assert.match(by['1'].reasonLine, /1 seed in each conference/);
  assert.equal(by['3'].canAdd, true);
  assert.equal(by['5'].tag, 'Used in WC');
  assert.equal(by['5'].reasonLine, 'You used him in WC.');
});

test('THE GAMES ROW: nfl-run sits with the NFL games, listed only when RUN_NFL_LOBBY is on (3 Dec), reads nothing while off', async () => {
  const e = PLAY_REGISTRY.find((x) => x.key === 'nfl-run');
  assert.ok(e, 'registered');
  assert.equal(e.sport, 'nfl');
  assert.equal(e.game, 'run');
  assert.equal(e.href, '/run/nfl');
  assert.ok(!listedGames(PLAY_REGISTRY, {}).includes(e));
  assert.ok(!listedGames(PLAY_REGISTRY, { RUN_NFL: 'on' }).includes(e), 'open by link is not listed');
  assert.ok(listedGames(PLAY_REGISTRY, { RUN_NFL: 'on', RUN_NFL_LOBBY: 'on' }).includes(e));
  assert.ok(!listedGames(PLAY_REGISTRY, { RUN_CFP: 'on', RUN_CFP_LOBBY: 'on' }).includes(e), 'the CFP flags do not list the NFL row');
  const prev = process.env.RUN_NFL;
  try {
    delete process.env.RUN_NFL;
    assert.equal(await e.read({ now: NOW, uid: null }), null, 'off: no state, so no row');
  } finally { if (prev === undefined) delete process.env.RUN_NFL; else process.env.RUN_NFL = prev; }
  const item = nflRunItem(e, { contest: { meta: { label: 'Wild Card' }, settled: false }, next: { kickoffAt: at(5) }, filled: 2, size: 6 }, { signedIn: true, now: NOW });
  assert.equal(item.title, 'The Run · NFL');
  assert.equal(item.status, '2 of 6 set');
  assert.equal(item.href, '/run/nfl');
  assert.match(nflRunItem(e, { contest: { meta: { label: 'Wild Card' }, settled: false }, next: { kickoffAt: at(5) }, filled: 0, size: 6 }, { signedIn: false, now: NOW }).status, /six a round/);
});

test('THE SCREENS CONFIG: two football sports, each with its own base and flag; anything else throws', () => {
  assert.equal(screenOf('nfl').base, '/run/nfl');
  assert.equal(screenOf().base, '/run/cfp');
  assert.equal(screenOf('nfl').eyebrow, 'THE RUN · NFL');
  assert.ok(isFootballSport('nfl') && isFootballSport('cfb') && !isFootballSport('mlb'));
  assert.equal(footballFlagOn('nfl', { RUN_NFL: 'on' }), true);
  assert.equal(footballFlagOn('nfl', { RUN_CFP: 'on' }), false);
  assert.equal(footballFlagOn('cfb', { RUN_NFL: 'on' }), false);
  assert.equal(footballFlagOn('mlb', { RUN_NFL: 'on', RUN_CFP: 'on' }), false);
  assert.throws(() => screenOf('mlb'), /no football screens/);
});

test('SIX SLOTS: QB, RB, WR, TE, FLEX, FLEX - an NFL six scores via the Weekly\'s PPR, and the rules read six', () => {
  const nfl = runSport('nfl');
  assert.deepEqual(nfl.slots, ['qb', 'rb', 'wr1', 'te', 'flex', 'flex2']);
  assert.equal(nfl.rosterSize, 6);
  assert.deepEqual(nfl.slots.map((s) => nfl.slotLabel[s]), ['QB', 'RB', 'WR', 'TE', 'FLEX', 'FLEX']);
  const lines = {
    qb: { pass_yds: 250, pass_td: 2, pass_int: 1 }, rb: { rush_att: 20, rush_yds: 100, rush_td: 1 },
    wr1: { rec: 8, rec_yds: 100, rec_td: 1 }, te: { rec: 5, rec_yds: 60 },
    flex: { rec: 4, rec_yds: 40 }, flex2: { rush_att: 10, rush_yds: 50, rec: 2, rec_yds: 10, fumbles_lost: 1 },
  };
  const pos = { qb: 'QB', rb: 'RB', wr1: 'WR', te: 'TE', flex: 'TE', flex2: 'RB' };
  const lineup = {}; const rows = [];
  nfl.slots.forEach((s, i) => {
    lineup[s] = { playerId: String(100 + i), teamId: 1, kind: pos[s], position: pos[s] };
    rows.push({ ...lines[s], match_id: 9, player_id: String(100 + i), source: 'nfl' });
  });
  const card = scoreRoster(lineup, rows, [{ teamId: 1, abbr: 'KC', alive: true, gamesPlayed: 1 }], { sport: 'nfl' });
  assert.equal(card.slots.length, 6);
  assert.equal(card.filled, 6);
  const want = nfl.slots.reduce((a, s) => a + fantasyPoints(toStatLine(lines[s]), 'ppr'), 0);
  assert.equal(card.total, Math.round(want * 10) / 10);
  assert.equal(card.slots.find((s) => s.slot === 'flex2').points, fantasyPoints(toStatLine(lines.flex2), 'ppr'));
  // the same player cannot hold both FLEXes, and FLEX2 is refused to a QB
  const board6 = { clubs: [{ teamId: 1, abbr: 'KC', seed: 2, bye: false }] };
  const opts = { board: board6, now: NOW, games: [], sport: 'nfl' };
  assert.equal(refuseReason({ flex: P(7, 1, 'TE') }, 'flex2', P(7, 1, 'TE'), opts), 'already_on_roster');
  assert.equal(refuseReason({}, 'flex2', P(8, 1, 'QB'), opts), 'wrong_kind');
  assert.equal(refuseReason({}, 'flex2', P(9, 1, 'WR'), opts), null);
  assert.equal(rosterState(lineup, { final: true, sport: 'nfl' }).state, 'set');
  // THE RULES TEXT reads six and lists FLEX, FLEX
  const rules = cfpRules('nfl');
  assert.match(rules[0], /^Pick 6 a round: QB, RB, WR, TE, FLEX, FLEX\./);
  assert.match(cfpRules('cfb')[0], /^Pick 6 a round: QB, RB, WR, WR, FLEX, FLEX\./, 'the CFP keeps two WRs');
  assert.match(rules[0], /each FLEX takes RB, WR or TE/);
  assert.match(rules[4], /Your one six counts/);
  assert.doesNotMatch(rules.join(' '), /\bfive\b/i);
});
