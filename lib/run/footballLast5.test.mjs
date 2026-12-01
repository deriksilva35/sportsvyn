// lib/run/footballLast5.test.mjs - the card's last five, PURE: team games newest
// first, DNP, the CFBD-or-BDL source choice, the cap.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
(function loadEnv(p) {
  let t; try { t = readFileSync(p, 'utf8'); } catch { return; }
  for (const line of t.split('\n')) {
    const s = line.trim(); if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('='); if (eq < 0) continue;
    const k = s.slice(0, eq).trim();
    let v = s.slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
})(path.join(REPO, '.env.local'));
process.env.DATABASE_URL ||= 'postgres://unused:unused@localhost/unused';   // lines.js imports the db module; nothing here queries

const { selectLast5, selectSeason } = await import('./footballLast5.js');
const { availabilityOf } = await import('./footballAvailability.js');
const { cfbSourceFor } = await import('./lines.js');
const { footballLineScore, nflLineScore } = await import('./football.js');

const T = 7;
const day = (d) => `2026-11-${String(d).padStart(2, '0')}T20:00:00Z`;
const game = (id, d, over = {}) => ({ id, status: 'final', kickoff_at: day(d), home_team_id: T, away_team_id: 99, home_abbr: 'ME', away_abbr: 'OPP', ...over });
const rec = (id, yds = 80) => ({ match_id: id, rec: 5, rec_yds: yds, rec_td: 1 });

test('team games only, final only, newest first, capped at five', () => {
  const matches = [1, 2, 3, 4, 5, 6, 7].map((i) => game(i, i));
  matches.push(game(50, 20, { home_team_id: 1, away_team_id: 2 }));            // not his team
  matches.push(game(51, 21, { status: 'scheduled' }));                          // not played
  const cfbdMatchIds = [1, 2, 3, 4, 5, 6, 7, 50, 51];
  const r = selectLast5({ teamId: T, matches, cfbdMatchIds, cfbdRows: matches.map((m) => rec(m.id)) });
  assert.deepEqual(r.map((g) => g.matchId), ['7', '6', '5', '4', '3']);
  assert.equal(selectLast5({ teamId: T, matches, cfbdMatchIds, cap: 2 }).length, 2);
});

test('home is vs, away is @, with the opponent abbreviation', () => {
  const r = selectLast5({
    teamId: T, cfbdMatchIds: [1, 2],
    matches: [game(1, 1), game(2, 2, { home_team_id: 99, away_team_id: T, home_abbr: 'HOST', away_abbr: 'ME' })],
    cfbdRows: [rec(1), rec(2)],
  });
  assert.deepEqual(r.map((g) => [g.home, g.opponent]), [[false, 'HOST'], [true, 'OPP']]);
});

test('a game he has no line in is DNP (points null), and a row with no offense is DNP too', () => {
  const r = selectLast5({
    teamId: T, cfbdMatchIds: [1, 2, 3],
    matches: [game(1, 1), game(2, 2), game(3, 3)],
    cfbdRows: [rec(1), { match_id: 3, rush_car: 0, rec: 0, rec_yds: 0 }],
  });
  assert.deepEqual(r.map((g) => [g.matchId, g.dnp, g.points]), [['3', true, null], ['2', true, null], ['1', false, footballLineScore(null, rec(1))]]);
  assert.equal(r[2].line, '5-80 rec · 1 TD');
  assert.equal(r[0].line, null);
});

test('a final game with no box rows at all is skipped, not shown as DNP', () => {
  const r = selectLast5({
    teamId: T, cfbdMatchIds: [1, 3], matches: [game(1, 1), game(2, 2), game(3, 3)], cfbdRows: [rec(1), rec(3)],
  });
  assert.deepEqual(r.map((g) => g.matchId), ['3', '1']);
});

test('SOURCE: CFBD once the game is final and CFBD has it, else the BDL live lines', () => {
  const withCfbd = new Set([1]);
  assert.equal(cfbSourceFor({ id: 1, status: 'final' }, withCfbd), 'cfbd');
  assert.equal(cfbSourceFor({ id: 2, status: 'final' }, withCfbd), 'bdl');
  const r = selectLast5({
    teamId: T,
    matches: [game(1, 1), game(2, 2), game(3, 3)],
    cfbdMatchIds: [1, 3], liveMatchIds: [1, 2],              // game 1 has both: CFBD wins; game 3 has CFBD only
    cfbdRows: [rec(1, 100), rec(3, 60)],
    liveRows: [rec(1, 999), rec(2, 40)],
  });
  const by = Object.fromEntries(r.map((g) => [g.matchId, g]));
  assert.equal(by[1].source, 'cfbd');
  assert.equal(by[1].points, footballLineScore(null, rec(1, 100)), 'the CFBD line, not the BDL one');
  assert.equal(by[2].source, 'bdl');
  assert.equal(by[2].points, footballLineScore(null, rec(2, 40)));
  assert.equal(by[3].source, 'cfbd');
});

test('nothing for a club with no games', () => {
  assert.deepEqual(selectLast5({ teamId: 123, matches: [game(1, 1)], cfbdMatchIds: [1] }), []);
  assert.deepEqual(selectLast5({ teamId: T }), []);
});

test('NFL: BDL rows only - the team last five with box rows, NFL scoring, DNP for a game he missed', () => {
  const nrow = (id, yds) => ({ match_id: id, rec: 4, rec_yds: yds, rec_td: 0, rush_att: 2, rush_yds: 9, fumbles_lost: 0 });
  const matches = [1, 2, 3, 4, 5, 6, 7].map((i) => game(i, i));
  const r = selectLast5({
    sport: 'nfl', teamId: T, matches,
    nflMatchIds: [1, 2, 3, 4, 6, 7],                // game 5 has no box rows at all: skipped
    nflRows: [nrow(7, 70), nrow(4, 50), nrow(3, 30), nrow(2, 20), nrow(1, 10)],   // none for 6: DNP
  });
  assert.deepEqual(r.map((g) => g.matchId), ['7', '6', '4', '3', '2']);
  assert.ok(r.every((g) => g.source === 'nfl'));
  assert.equal(r[1].dnp, true);
  assert.equal(r[1].points, null);
  assert.equal(r[0].points, nflLineScore(null, nrow(7, 70)));
  assert.equal(r[0].line, '2-9 rush · 4-70 rec', 'NFL rush_att reads as carries in the line');
});

test('SEASON: every completed team game, newest first; a game with box rows but no line for him is DNP (the Toney case)', () => {
  // His own rows stop at game 4; the team played 5-8 (box rows exist for them) - they are DNP rows, not dropped.
  const matches = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => game(i, i));
  const cfbdMatchIds = [1, 2, 3, 4, 5, 6, 7, 8];
  const cfbdRows = [1, 2, 3, 4].map((i) => rec(i));
  const last5 = selectLast5({ teamId: T, matches, cfbdMatchIds, cfbdRows });
  assert.deepEqual(last5.map((g) => [g.matchId, g.dnp]), [['8', true], ['7', true], ['6', true], ['5', true], ['4', false]]);
  const season = selectSeason({ teamId: T, matches, cfbdMatchIds, cfbdRows });
  assert.equal(season.length, 8);
  assert.deepEqual(season.map((g) => g.matchId), ['8', '7', '6', '5', '4', '3', '2', '1']);
  assert.equal(season.filter((g) => g.dnp).length, 4);
  // The availability rule over that log: missed the last game, four straight.
  const av = availabilityOf(season);
  assert.deepEqual([av.played, av.total, av.streak, av.warn], [4, 8, 4, true]);
});

test('an opponent with no abbreviation on file reads as initials / first letters, never null or a full name', async () => {
  const { abbrOrFallback } = await import('./footballLast5.js');
  assert.equal(abbrOrFallback('PITT', 'Pittsburgh'), 'PITT');
  assert.equal(abbrOrFallback(null, 'Florida A&M'), 'FAM');
  assert.equal(abbrOrFallback(null, 'Citadel'), 'CITA');
  assert.equal(abbrOrFallback(null, ''), null);
  const r = selectLast5({ teamId: T, cfbdMatchIds: [1], matches: [game(1, 1, { away_abbr: null, away_name: 'Florida A&M' })], cfbdRows: [rec(1)] });
  assert.equal(r[0].opponent, 'FAM');
});
