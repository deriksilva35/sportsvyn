// lib/run/sports.test.mjs - The Run off baseball: the registry, football's
// five, its scorer (the Weekly's PPR table, imported), the CFB source switch,
// the stats gate, the burn at kickoff, best-of-1 series and the preview's
// exclusion from the total. PURE: fixtures only, DEV holds no CFB data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runSport, RUN_SPORTS, seasonNowFor, CFB_STAGES, runSportOrMlb } from './sports.js';
import { refuseReason, rosterState, roundOf, weekOf, DNF, SLOTS, MAX_PER_CLUB, progress } from './rules.js';
import { scoreRoster, settleGate, runTotal, clubStateFrom } from './settle.js';
import { burnedFrom, startedClubsOf } from './pool.js';
import { pickCfbLines, statsGateFrom } from './lines.js';
import { cfbStatLine, footballEligible, FOOTBALL_SLOTS, FOOTBALL_RULES_LINE } from './football.js';
import { fantasyPoints } from '../fantasy/scoring.js';
import { shapeSeries } from '../mlb/series.js';
import { STAGES as BRACKET_STAGES, GAMES_IN_STAGE } from '../football/bracket.js';
import { cfbSeasonOf } from '../football/advance.js';

test('THE REGISTRY: baseball unchanged, football six, unknown refused', () => {
  assert.deepEqual(RUN_SPORTS, ['mlb', 'cfb', 'nfl']);
  const mlb = runSport();
  assert.equal(mlb.sport, 'mlb', 'the default is baseball, so old callers are unchanged');
  assert.deepEqual(mlb.slots, SLOTS);
  assert.equal(mlb.rosterSize, 9);
  assert.equal(mlb.maxPerClub, 3);
  assert.equal(MAX_PER_CLUB, 3);
  const cfb = runSport('cfb');
  assert.deepEqual(cfb.slots, ['qb', 'rb', 'wr1', 'wr2', 'flex', 'flex2']);
  assert.equal(cfb.rosterSize, 6);
  assert.equal(cfb.slotLabel.flex2, 'FLEX');
  assert.equal(cfb.maxPerClub, null, 'no club cap for the CFP (ruled 30 Nov)');
  assert.equal(cfb.dnf, false);
  assert.deepEqual(cfb.rounds, ['first_round', 'quarterfinal', 'semifinal', 'final']);
  assert.deepEqual(cfb.gamesInRound, { first_round: 4, quarterfinal: 4, semifinal: 2, final: 1 });
  assert.deepEqual(cfb.byeSeeds.first_round, [1, 2, 3, 4]);
  assert.equal(cfb.seedMax, 12);
  assert.throws(() => runSport('nhl'), /unknown sport/);
  assert.equal(runSportOrMlb('sentinel').sport, 'mlb');
});

test('THE ROUND KEYS ARE THE BRACKET STAGER\'S (lib/football/bracket.js), one list', () => {
  assert.equal(CFB_STAGES, BRACKET_STAGES, 'the same frozen array, not a copy');
  assert.equal(runSport('cfb').gamesInRound, GAMES_IN_STAGE);
  assert.equal(roundOf(2, 'cfb'), 'quarterfinal');
  assert.equal(weekOf('final', 'cfb'), 4);
  assert.equal(weekOf('final'), null, "baseball has no 'final' round");
  assert.equal(roundOf(1), 'wild_card');
});

test('SEASON PER SPORT (Risk 8): January football is the autumn season, baseball is its year', () => {
  assert.equal(seasonNowFor('cfb', '2027-01-19T12:00:00Z'), 2026);
  assert.equal(seasonNowFor('cfb', '2026-12-19T12:00:00Z'), 2026);
  assert.equal(seasonNowFor('mlb', '2027-01-19T12:00:00Z'), 2027);
  for (const d of ['2027-01-01T00:00:00Z', '2027-06-30T23:00:00Z', '2027-07-01T00:00:00Z', '2026-09-01T00:00:00Z']) {
    assert.equal(seasonNowFor('cfb', d), cfbSeasonOf(d), `agrees with the advance job on ${d}`);
  }
});

const P = (playerId, teamId, position) => ({ playerId: String(playerId), teamId, position, kind: position });
const BOARD = { clubs: [{ teamId: 1, abbr: 'OSU' }, { teamId: 2, abbr: 'UGA' }, { teamId: 3, abbr: 'ORE', bye: true }] };

test('FOOTBALL ELIGIBILITY: QB / RB / WR / WR / FLEX / FLEX (RB, WR, TE)', () => {
  assert.equal(footballEligible('qb', P(1, 1, 'QB')), true);
  assert.equal(footballEligible('qb', P(1, 1, 'RB')), false);
  assert.equal(footballEligible('flex', P(1, 1, 'TE')), true);
  assert.equal(footballEligible('flex', P(1, 1, 'QB')), false, 'no superflex');
  assert.equal(footballEligible('flex2', P(1, 1, 'RB')), true);
  assert.equal(footballEligible('flex2', P(1, 1, 'QB')), false);
  assert.equal(footballEligible('wr2', P(1, 1, 'wr')), true, 'case-insensitive');
  assert.equal(refuseReason({}, 'wr1', P(1, 1, 'QB'), { board: BOARD, sport: 'cfb' }), 'wrong_kind');
  assert.equal(refuseReason({}, 'bat1', P(1, 1, 'WR'), { board: BOARD, sport: 'cfb' }), 'bad_slot');
  assert.equal(refuseReason({}, 'flex', P(1, 3, 'TE'), { board: BOARD, sport: 'cfb' }), 'club_has_bye',
    'seeds 1-4 sit the first round out');
});

test('NO CLUB CAP FOR FOOTBALL: a whole roster from one club is legal; baseball keeps three', () => {
  const four = { qb: P(1, 1, 'QB'), rb: P(2, 1, 'RB'), wr1: P(3, 1, 'WR'), wr2: P(4, 1, 'WR') };
  assert.equal(refuseReason(four, 'flex', P(5, 1, 'TE'), { board: BOARD, sport: 'cfb' }), null);
  assert.equal(refuseReason({ ...four, flex: P(5, 1, 'TE') }, 'flex2', P(6, 1, 'RB'), { board: BOARD, sport: 'cfb' }), null);
  const three = { bat1: { playerId: '1', teamId: 1 }, bat2: { playerId: '2', teamId: 1 }, bat3: { playerId: '3', teamId: 1 } };
  assert.equal(refuseReason(three, 'bat4', { playerId: '4', teamId: 1, kind: 'bat' }, { board: BOARD }), 'max_per_club');
});

test('THE LOCK IS THE CLUB\'S, football too: a slot seals at his team\'s kickoff', () => {
  const games = [{ matchId: '9', kickoffAt: '2026-12-19T17:00:00Z', status: 'scheduled', homeTeamId: 1, awayTeamId: 2 }];
  const before = new Date('2026-12-19T16:59:00Z'); const after = new Date('2026-12-19T17:00:00Z');
  assert.equal(refuseReason({}, 'qb', P(1, 1, 'QB'), { board: BOARD, sport: 'cfb', games, now: before }), null);
  assert.equal(refuseReason({}, 'qb', P(1, 1, 'QB'), { board: BOARD, sport: 'cfb', games, now: after }), 'game_started');
  assert.equal(refuseReason({ qb: P(1, 1, 'QB') }, 'qb', P(7, 2, 'QB'), { board: BOARD, sport: 'cfb', games, now: after }),
    'game_started', 'and a sealed slot cannot be swapped');
});

test('NO DNF FOR FOOTBALL: an empty slot is 0, an empty six is short on 0', () => {
  assert.deepEqual(rosterState({}, { final: true, sport: 'cfb' }), { state: 'short', filled: 0, dnfSlots: 6 });
  assert.equal(rosterState({ qb: P(1, 1, 'QB') }, { final: true, sport: 'cfb' }).dnfSlots, 5);
  const full = Object.fromEntries(FOOTBALL_SLOTS.map((s, i) => [s, P(i, 1, 'WR')]));
  assert.equal(rosterState(full, { sport: 'cfb' }).state, 'set');
  assert.equal(rosterState({}, { final: true }).state, DNF, 'baseball keeps its DNF round');
  const prog = progress({ qb: P(1, 1, 'QB') }, BOARD, new Date(), { sport: 'cfb' });
  assert.equal(prog.total, 6); assert.equal(prog.toGo, 5); assert.equal(prog.arms, undefined);
});

test('THE SCORER IS THE WEEKLY\'S PPR TABLE, imported (cfbStatLine is the only CFB code)', () => {
  const qbRow = { match_id: 9, player_id: '11', pass_cmp: 20, pass_att: 30, pass_yds: 250, pass_td: 2, pass_int: 1, rush_car: 5, rush_yds: 30, source: 'cfbd' };
  const wrRow = { match_id: 9, player_id: '12', rec: 6, rec_yds: 80, rec_td: 1, fum_lost: 1, source: 'cfbd' };
  assert.deepEqual(cfbStatLine(wrRow).fumblesLost, 1, 'fum_lost -> fumblesLost');
  assert.equal(cfbStatLine({ xpm: 3 }).xp, 3, 'xpm -> xp');
  const lineup = { qb: P(11, 1, 'QB'), wr1: P(12, 1, 'WR') };
  const card = scoreRoster(lineup, [qbRow, wrRow], [{ teamId: 1, abbr: 'OSU', alive: true, gamesPlayed: 1 }], { sport: 'cfb' });
  const qb = card.slots.find((s) => s.slot === 'qb');
  const wr = card.slots.find((s) => s.slot === 'wr1');
  assert.equal(qb.points, fantasyPoints({ passYds: 250, passTd: 2, int: 1, rushYds: 30 }, 'ppr'));
  assert.equal(qb.points, 19);
  assert.equal(wr.points, 18, '6 rec + 8.0 yds + 6 TD - 2 fumble lost (PPR)');
  assert.equal(card.total, 37);
  assert.equal(card.slots.length, 6);
  assert.equal(card.slots.find((s) => s.slot === 'flex').state, 'empty');
  // A LINEUP SAVED BEFORE flex2 existed: the missing slot is empty and scores 0, the total is unchanged.
  assert.equal(card.slots.find((s) => s.slot === 'flex2').state, 'empty');
  assert.equal(card.slots.find((s) => s.slot === 'flex2').points ?? 0, 0);
  assert.equal(qb.line, '20/30 250 pass · 5-30 rush · 2 TD · 1 INT');
  assert.equal(qb.source, 'cfbd');
  const src = readFileSync(new URL('./football.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ fantasyPoints, SCORING, RECEPTION_PTS \} from '\.\.\/fantasy\/scoring\.js'/);
  assert.doesNotMatch(src, /passYdsPerPt:\s*\d/, 'no copy of the points table');
  assert.match(FOOTBALL_RULES_LINE.skill, /Rec 1/);
});

test('A LIVE (BDL) SLOT SAYS SO until every row is CFBD\'s', () => {
  const rows = [{ match_id: 9, player_id: '11', pass_yds: 100, source: 'bdl' }];
  const card = scoreRoster({ qb: P(11, 1, 'QB') }, rows, [], { sport: 'cfb' });
  assert.equal(card.slots[0].source, 'bdl');
});

test('CFB SOURCES: final + CFBD rows -> CFBD; else BDL live, unmapped dropped and counted', () => {
  const matches = [{ id: 1, status: 'final' }, { id: 2, status: 'final' }, { id: 3, status: 'live' }];
  const cfbdRows = [{ match_id: 1, player_id: 100, rec: 5 }];
  const liveRows = [
    { match_id: 1, player_id: 100, rec: 4 },          // superseded: match 1 has CFBD rows
    { match_id: 2, player_id: 200, rec: 3 },          // final inside CFBD's lag: live stands
    { match_id: 3, player_id: 300, rec: 2 },
    { match_id: 3, player_id: null, rec: 9 },         // no xref: dropped, counted, never guessed
  ];
  const { rows, unmapped, sourceBy } = pickCfbLines({ matches, cfbdRows, liveRows });
  assert.deepEqual(sourceBy, { 1: 'cfbd', 2: 'bdl', 3: 'bdl' });
  assert.equal(unmapped, 1);
  assert.deepEqual(rows.map((r) => [r.match_id, r.player_id, r.source, r.rec]),
    [[1, '100', 'cfbd', 5], [2, '200', 'bdl', 3], [3, '300', 'bdl', 2]]);
  const lines = readFileSync(new URL('./lines.js', import.meta.url), 'utf8');
  assert.match(lines, /p\.external_ids->>'bdl_ncaaf' = l\.bdl_player_id::text/, 'the xref is read, not guessed');
});

test('THE CFB SETTLE GATE: every game final AND every match with CFBD rows', () => {
  assert.deepEqual(statsGateFrom([1, 2], [1]), { ok: false, missing: [2] });
  assert.deepEqual(statsGateFrom([1, 2], [2, 1]), { ok: true, missing: [] });
  const meta = { round: 'first_round', matchIds: [1, 2] };
  const series = [{ key: 'a', winner: 5 }, { key: 'b', winner: 6 }];
  assert.equal(settleGate({ meta, series, stats: { ok: false, missing: [2] } }).reason, 'stats-pending');
  assert.deepEqual(settleGate({ meta, series, stats: { ok: false, missing: [2] } }).waitingOn, [2]);
  assert.equal(settleGate({ meta, series, stats: { ok: true, missing: [] } }).ok, true);
  assert.equal(settleGate({ meta, series: [{ key: 'a', winner: null }], stats: { ok: false } }).reason, 'series-pending',
    'the games come first');
  assert.equal(settleGate({ meta, series }).ok, true, 'baseball (no stats gate) unchanged');
  const pv = { preview: true };
  assert.equal(settleGate({ meta: pv, previewComplete: { complete: true }, stats: { ok: false, missing: [1] } }).reason, 'stats-pending');
});

test('BEST-OF-1: a football round\'s "series" is one game, decided by its final', () => {
  const row = (id, stage, h, a, hs, as, status) => ({
    id, slug: `g${id}`, stage, kickoff_at: '2026-12-19T17:00:00Z', status, home_score: hs, away_score: as,
    home_team_id: h, away_team_id: a, home_abbr: `T${h}`, away_abbr: `T${a}`,
  });
  const spec = runSport('cfb');
  const s = shapeSeries([row(1, 'first_round', 5, 12, 31, 17, 'final'), row(2, 'first_round', 6, 11, null, null, 'scheduled')],
    { bestOf: spec.bestOf, stageLabel: spec.stageLabel });
  assert.equal(s.length, 2);
  const done = s.find((x) => x.key === 'first_round:T12-T5');
  assert.equal(done.bestOf, 1); assert.equal(done.clinch, 1); assert.equal(done.winner, 5);
  assert.equal(done.label, 'CFP First Round');
  assert.equal(s.find((x) => x.key === 'first_round:T11-T6').winner, null);
  assert.equal(shapeSeries([row(1, 'first_round', 5, 12, 31, 17, 'final')]).length, 0,
    "baseball's default best-of knows no 'first_round'");
  const clubs = clubStateFrom(s, []);
  assert.equal(clubs.find((c) => c.teamId === 12).alive, false);
  assert.equal(clubs.find((c) => c.teamId === 5).gamesPlayed, 1);
});

test('THE FOOTBALL BURN: spent once his club kicked off in that round, not at commit', () => {
  const rows = [
    { contest_id: 1, round: 'first_round', settled: true, lineup: { qb: P(1, 5, 'QB') }, match_ids: [10] },
    { contest_id: 2, round: 'quarterfinal', settled: false, match_ids: [20, 21],
      lineup: { qb: P(2, 6, 'QB'), rb: P(3, 7, 'RB') } },
  ];
  const games = [
    { matchId: '20', kickoffAt: '2027-01-01T17:00:00Z', status: 'final', homeTeamId: 6, awayTeamId: 9 },
    { matchId: '21', kickoffAt: '2027-01-01T21:00:00Z', status: 'scheduled', homeTeamId: 7, awayTeamId: 8 },
  ];
  const now = new Date('2027-01-01T19:00:00Z');
  const startedBy = new Map([['2', startedClubsOf(rows[1], games, now)]]);
  assert.deepEqual([...startedBy.get('2')], ['6']);
  const used = burnedFrom(rows, new Map(), { slots: runSport('cfb').slots, startedBy });
  assert.deepEqual([...used.keys()].sort(), ['1', '2'], 'settled round + kicked-off club; club 7 not yet');
  // Baseball's rule is unchanged: committed burns.
  const mlb = burnedFrom([{ round: 'wild_card', settled: false, lineup: { bat1: { playerId: '9', teamId: 1 } } }]);
  assert.deepEqual([...mlb.keys()], ['9']);
});

test('THE PREVIEW IS NEVER IN THE TOTAL; it ranks on its own board', () => {
  const rounds = [
    { settled: true, points: 40, state: 'set' },
    { settled: true, points: 99, state: 'set', meta: { preview: true } },
    { settled: true, points: 10, state: 'short', preview: true },
  ];
  assert.deepEqual(runTotal(rounds, { sport: 'cfb' }), { total: 40, rounds: 1, dnf: 0, of: 6 });
  assert.equal(runTotal(rounds).of, 9);
});

test('EVERY RUN QUERY THAT READS CONTESTS NAMES ITS SPORT (Risk 7)', () => {
  for (const f of ['create.js', 'settle.js', 'pool.js', 'board.js', 'preview.js']) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /sport = 'mlb'\s+AND/, `${f} hardcodes baseball in SQL`);
    for (const q of src.split("game_type = 'run'").slice(1)) {
      // the WHERE that follows names a sport, or reads one row by id
      const head = q.slice(0, 160);
      assert.ok(/sport = \$\{sport\}/.test(head) || /\bid = \$\{/.test(src.slice(src.indexOf(q) - 200, src.indexOf(q))),
        `${f}: a run query without its sport: ${head.slice(0, 80)}`);
    }
  }
});

test('PLAYER STATUS GUARDS THE FOOTBALL ADD (lib/run/status.js): OUT refuses, Q warns', () => {
  const src = readFileSync(new URL('./entry.js', import.meta.url), 'utf8');
  const save = src.split('export async function saveRunPick')[1].split('\n}\n')[0];
  assert.match(save, /statusFor\(sport, \[player\.playerId\]\)/);
  assert.match(save, /const v = canAdd\(st\?\.status, st\?\.note\);/);
  assert.match(save, /if \(!v\.ok\) return \{ ok: false, reason: v\.reason \};/);
  assert.match(save, /warning \? \{ warning \} : \{\}/);
  // after the rules: a wrong-slot pick is still 'wrong_kind'
  assert.ok(save.indexOf('refuseReason(') < save.indexOf('statusFor('));
});
