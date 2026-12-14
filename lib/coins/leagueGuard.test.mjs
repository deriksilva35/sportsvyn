// lib/coins/leagueGuard.test.mjs - COINS COME ONLY FROM THE SPORTSVYN CONTEST (Derik, 14 Dec): a private league
// never mints. A source guard, so a future edit that reads a league board into the mint fails here, not on a
// payout. The behaviour half (a league-only bracket / six earns 0) is in special.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const FILES = ['./mint.js', './close.js', './rules.js', './drum.js'];

test('THE MINT NAMES NO LEAGUE TABLE: no run_league_sixes, league_members, league standings or league boards', () => {
  for (const f of FILES) {
    const src = code(f);
    for (const bad of ['run_league_sixes', 'league_members', 'player_leagues', 'league_bracket_settings', 'leagueSixes', 'leaguesForBoard', 'boardScope', 'league_boards']) {
      assert.equal(src.includes(bad), false, `${f} must not read ${bad}: coins come only from the Sportsvyn contest`);
    }
  }
});

test('EVERY bracket_placements READ IN THE MINT IS THE SPORTSVYN PLACEMENT (league_id IS NULL)', () => {
  const src = code('./mint.js');
  const reads = [...src.matchAll(/bracket_placements p WHERE([^`]*)`/g)];
  assert.ok(reads.length >= 1, 'the Sportsvyn-placement check exists');
  for (const m of reads) assert.match(m[1], /p\.league_id IS NULL/, 'a placement read in the mint is the Sportsvyn one');
  assert.equal((src.match(/bracket_placements/g) ?? []).length, reads.length, 'no other use of the table');
});

test('THE ONLY STANDINGS THE MINT READS ARE contest_entries (Sportsvyn) AND daily_board_runs', () => {
  const src = code('./mint.js');
  const from = [...src.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]+)/g)].map((m) => m[1]);
  const allowed = new Set(['contests', 'contest_entries', 'users', 'daily_boards', 'daily_board_runs', 'coin_weeks', 'arcade_points', 'coin_mint', 'drum_prizes', 'jsonb_to_recordset', 'bracket_entries', 'bracket_placements', 'wk', 'p', 'm']);
  for (const t of from) assert.ok(allowed.has(t), `mint.js reads ${t}, which is not on the Sportsvyn-only list`);
});
