// scripts/nfl-postseason-import.mjs - the NFL playoff bracket into matches, with its Run rounds.
// The NFL twin of scripts/cfb-postseason-import.mjs. DRY RUN BY DEFAULT.
//
//   set -a && . ./.env.local && set +a
//   node scripts/nfl-postseason-import.mjs --prod 2026                       # dry run
//   node scripts/nfl-postseason-import.mjs --prod --seeds seeds.json 2026    # dry run, hand-entered field
//   DATABASE_URL="$PROD_DATABASE_URL" node scripts/nfl-postseason-import.mjs --prod --apply 2026
//
// --prod --apply NEEDS DATABASE_URL = PROD_DATABASE_URL, for the reason the MLB and CFB scripts
// learned: this script writes through its own PROD connection, but ensureRunRounds queries through
// lib/db.js (DATABASE_URL). Pointed at two databases the stages land on PROD and the round is looked
// for on DEV.
//
// WHERE THE GAMES COME FROM: our own matches table - BDL's postseason rows (season_phase 'POST'),
// which the games sync already writes. NO provider call, no quota. The ROUND is the game's week
// (lib/football/nflBracket.js: 1 Wild Card, 2 Divisional, 3 Conference, the last week the Super Bowl),
// so staging needs no seeds and a round is placed the moment BDL lists its games.
//
// WHERE THE SEEDS COME FROM: team_records.playoff_seed (season_type 'regular'), which standings-nfl
// writes hourly from BDL's standings - 1-7 per conference. They decide only the byes (the 1 seed in
// each conference) and what the board prints beside a club. The Wild Card's Run round is NOT OPENED
// until the field is 7 + 7 clubs and agrees with the games (2v7, 3v6, 4v5, no 1 seed in it): that
// prints HELD and the staging still goes ahead. Pass --seeds <file.json> to enter the field by hand:
//   { "AFC": [seed1, seed2, ... seed7], "NFC": [ ... ] }      a club is a team id, slug, name,
// short name or abbreviation. A hand field REPLACES the stored one for this run and is written to
// team_records.playoff_seed - NOTE standings-nfl rewrites that column hourly from BDL, so a hand
// field is only good for the run that applies it (the Wild Card board freezes its seeds at open);
// later rounds read BDL's seeds again.
//
// ON --apply, AFTER THE WRITES (and unless HELD): ensureRunRounds(season, { sport: 'nfl' }) opens every
// Run round that is whole.
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { NFL_STAGES, NFL_STAGE_LABEL, NFL_GAMES_IN_STAGE, planNflPostseason } from '../lib/football/nflBracket.js';

const args = process.argv.slice(2);
const PROD = args.includes('--prod');
const APPLY = args.includes('--apply');
const seedsAt = args.indexOf('--seeds');
const SEEDS_FILE = seedsAt >= 0 ? args[seedsAt + 1] : null;
const seasons = args.filter((a, i) => !a.startsWith('--') && !(seedsAt >= 0 && i === seedsAt + 1));
if (!seasons.length) { console.error('REFUSE: name a season, e.g. 2026 (the January games belong to the autumn season)'); process.exit(1); }
if (seedsAt >= 0 && !SEEDS_FILE) { console.error('REFUSE: --seeds needs a file'); process.exit(1); }

const url = PROD ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL;
if (!url) { console.error('REFUSE: database url missing in env'); process.exit(1); }
if (PROD && APPLY && process.env.DATABASE_URL !== process.env.PROD_DATABASE_URL) {
  console.error('REFUSE: --prod --apply opens Run rounds through lib/db.js, which reads DATABASE_URL -');
  console.error('and it is not PROD here. Run it as:');
  console.error('  DATABASE_URL="$PROD_DATABASE_URL" node scripts/nfl-postseason-import.mjs --prod --apply <season>');
  process.exit(1);
}
const sql = neon(url);
console.log(`TARGET ${new URL(url).host} | FP ${crypto.createHash('sha256').update(url).digest('hex').slice(0, 12)} | ${APPLY ? 'APPLY' : 'DRY RUN'} | seeds ${SEEDS_FILE ? `hand-entered (${SEEDS_FILE})` : 'from standings'}`);

const [league] = await sql`SELECT id FROM leagues WHERE slug = 'nfl' LIMIT 1`;
if (!league) { console.error('REFUSE: no nfl league row'); process.exit(1); }

const norm = (v) => String(v ?? '').trim().toLowerCase();
const teams = await sql`SELECT id, slug, name, short_name, abbreviation, current_conference AS conf FROM teams WHERE league_id = ${league.id}`;
const confOf = new Map(teams.filter((t) => t.conf === 'AFC' || t.conf === 'NFC').map((t) => [String(t.id), t.conf]));
const label = new Map(teams.map((t) => [String(t.id), t.abbreviation ?? t.short_name ?? t.name]));

/** The hand-entered field -> Map(teamId -> seed), every club resolved to exactly one team or REFUSE. */
function handSeeds() {
  if (!SEEDS_FILE) return null;
  let raw;
  try { raw = JSON.parse(readFileSync(SEEDS_FILE, 'utf8')); } catch (e) { console.error(`REFUSE: cannot read ${SEEDS_FILE}: ${e.message}`); process.exit(1); }
  const seedOf = new Map();
  for (const conf of ['AFC', 'NFC']) {
    const list = raw?.[conf];
    if (!Array.isArray(list) || list.length !== 7) { console.error(`REFUSE: ${conf} must list seven clubs in seed order`); process.exit(1); }
    list.forEach((club, i) => {
      const want = norm(club);
      const hit = teams.filter((t) => String(t.id) === want || [t.slug, t.name, t.short_name, t.abbreviation].some((x) => norm(x) === want));
      if (hit.length !== 1) { console.error(`REFUSE: ${conf} seed ${i + 1} "${club}" matched ${hit.length} clubs`); process.exit(1); }
      if (hit[0].conf !== conf) { console.error(`REFUSE: ${conf} seed ${i + 1} "${club}" is in the ${hit[0].conf ?? '?'}`); process.exit(1); }
      seedOf.set(String(hit[0].id), i + 1);
    });
  }
  return seedOf;
}
const hand = handSeeds();

for (const season of seasons) {
  const rows = await sql`
    SELECT m.id, m.slug, m.stage, m.week, m.home_team_id, m.away_team_id, m.status
      FROM matches m
     WHERE m.league_id = ${league.id} AND m.season_year = ${Number(season)} AND m.season_phase = 'POST'
     ORDER BY m.kickoff_at`;
  console.log(`\n${season}: ${rows.length} postseason games in our schedule`);
  const games = rows.map((r) => ({ id: r.id, slug: r.slug, stage: r.stage, week: r.week, home: r.home_team_id, away: r.away_team_id }));
  const bySlug = new Map(games.map((g) => [String(g.id), g.slug]));
  if (!games.length && !hand) {
    console.log('  nothing to import - the bracket is not on the schedule yet.');
    // A run that found nothing is a run that applied nothing, and says so in the shape the advance
    // job reads - otherwise the daily timer would alert every morning of the weeks before the playoffs.
    if (APPLY) console.log('\nAPPLIED  staged 0 | seeds 0 | unplaced 0');
    continue;
  }
  const seedRows = (await sql`
    SELECT tr.team_id AS "teamId", tr.playoff_seed AS seed FROM team_records tr
     WHERE tr.league_id = ${league.id} AND tr.season = ${Number(season)} AND tr.season_type = 'regular'
       AND tr.playoff_seed BETWEEN 1 AND 7`);
  const [{ n: wcOpen }] = await sql`
    SELECT count(*)::int AS n FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${Number(season)} AND week = 1`;
  const plan = planNflPostseason({ games, seedRows, confOf, hand, roundOpen: { wild_card: wcOpen > 0 } });

  console.log('\n  round                    games');
  for (const st of NFL_STAGES) {
    const n = plan.counts[st] ?? 0;
    console.log(`  ${NFL_STAGE_LABEL[st].padEnd(24)} ${String(n).padStart(3)}${n && n !== NFL_GAMES_IN_STAGE[st] ? `   (a full round has ${NFL_GAMES_IN_STAGE[st]})` : ''}`);
  }
  console.log(`  placed by: the game's week`);
  console.log(`\n  seeds ${plan.seeds.size} clubs${plan.seeds.size === 14 ? '' : '  !! expected 14'} (${hand ? 'hand-entered' : 'standings'})`);
  for (const conf of ['AFC', 'NFC']) {
    const line = [...plan.seeds].filter(([t]) => confOf.get(t) === conf).sort((a, b) => a[1] - b[1])
      .map(([t, s]) => `${s} ${label.get(t) ?? t}`).join('  ');
    console.log(`    ${conf}: ${line || '(none)'}`);
  }
  for (const e of plan.fieldErrors) console.log(`  !! FIELD ${e}`);
  for (const e of plan.problems) console.log(`  !! SEEDS vs GAMES ${e}`);
  if (plan.skipped.length) {
    console.log('\n  NOT THE BRACKET (left alone):');
    for (const u of plan.skipped) console.log(`    ${bySlug.get(String(u.id)) ?? u.id}  [${u.why}]`);
  }
  if (plan.unplaced.length) {
    console.log('\n  COULD NOT PLACE (left as they are):');
    for (const u of plan.unplaced) console.log(`    ${bySlug.get(String(u.id)) ?? u.id}  [${u.why}]`);
  }
  console.log(`\n  would write ${plan.toWrite.length} stage(s)${hand ? `, ${plan.seeds.size} seed(s)` : ''}`);

  if (!APPLY) { console.log('\nDRY RUN ONLY.\n'); continue; }

  // STAGES: one UPDATE per game, only where stage IS NULL (the guard is in the WHERE too).
  let staged = 0;
  for (const w of plan.toWrite) {
    const r = await sql`UPDATE matches SET stage = ${w.stage}, updated_at = now() WHERE id = ${w.id} AND stage IS NULL RETURNING id`;
    staged += r.length;
  }

  // SEEDS: only a HAND field is written (standings-nfl owns the column otherwise). Update the row
  // that exists; insert one only for a club with none (data_provider 'nfl-import', no record claimed).
  let seeded = 0;
  if (hand && plan.fieldErrors.length === 0) {
    const field = [...plan.seeds.keys()].map(Number);
    await sql`UPDATE team_records SET playoff_seed = NULL, updated_at = now()
               WHERE league_id = ${league.id} AND season = ${Number(season)} AND season_type = 'regular'
                 AND playoff_seed IS NOT NULL AND NOT (team_id = ANY(${field}::int[]))`;
    for (const [team, seed] of plan.seeds) {
      const u = await sql`UPDATE team_records SET playoff_seed = ${seed}, updated_at = now()
                           WHERE league_id = ${league.id} AND team_id = ${Number(team)}
                             AND season = ${Number(season)} AND season_type = 'regular' RETURNING id`;
      if (!u.length) {
        await sql`INSERT INTO team_records (league_id, team_id, season, season_type, playoff_seed, conference, data_provider)
                  VALUES (${league.id}, ${Number(team)}, ${Number(season)}, 'regular', ${seed}, ${confOf.get(team) ?? null}, 'nfl-import')
                  ON CONFLICT (league_id, team_id, season, season_type) DO UPDATE SET playoff_seed = EXCLUDED.playoff_seed`;
      }
      seeded += 1;
    }
  }
  console.log(`\nAPPLIED  staged ${staged} | seeds ${seeded} | unplaced ${plan.unplaced.length}`);

  // THE RUN'S ROUNDS - unless the field is not usable for a Wild Card that is about to freeze it.
  console.log('\n  the run');
  if (plan.held) {
    console.log(`  HELD  run rounds not opened: ${plan.held}`);
    console.log('        fix the seeds (standings-nfl, or --seeds file.json) and run again.');
    continue;
  }
  const { ensureRunRounds } = await import('../lib/run/create.js');
  for (const r of await ensureRunRounds(Number(season), { sport: 'nfl' })) {
    const how = r.created
      ? `CREATED id=${r.id} · ${r.alive} clubs alive of ${r.clubs} · locks ${String(r.locksAt).slice(0, 16)}`
      : r.id ? `exists id=${r.id}` : `${r.reason}${r.have != null ? ` (${r.have} of ${r.want})` : ''}`;
    console.log(`    ${String(r.round).padEnd(14)} ${how}`);
  }
}
