// scripts/cfb-postseason-import.mjs - the CFP bracket into matches, with its Run rounds.
// The analogue of scripts/mlb-postseason-import.mjs. DRY RUN BY DEFAULT.
//
//   set -a && . ./.env.local && set +a
//   node scripts/cfb-postseason-import.mjs --prod 2026                       # dry run
//   node scripts/cfb-postseason-import.mjs --prod --seeds seeds.json 2026    # dry run, hand-entered field
//   DATABASE_URL="$PROD_DATABASE_URL" node scripts/cfb-postseason-import.mjs --prod --apply 2026
//
// --prod --apply NEEDS DATABASE_URL = PROD_DATABASE_URL, for the reason the MLB
// script learned on 29 Sep: this script writes through its own PROD connection,
// but ensureRunRounds queries through lib/db.js (DATABASE_URL). Pointed at two
// databases the stages land on PROD and the round is looked for on DEV.
//
// WHERE THE GAMES COME FROM: our own matches table. lib/gridiron/sync.js keeps
// CFBD's `notes` and `playoff` object on matches.metadata (cfbd_notes,
// cfbd_playoff), so this script makes NO provider call and spends no quota.
//
// WHERE THE ROUND COMES FROM (lib/football/bracket.js placeGames): CFBD's
// playoff.round, then its notes, then the two clubs' seeds - and they must
// agree. A game that cannot be placed is listed under COULD NOT PLACE and left
// alone; nothing is ever guessed (Risk 3, docs/design/football-run-seam.md).
//
// WHERE THE SEEDS COME FROM: CFBD names both seeds on every CFP game it lists,
// which covers the 5-12 field once the first round is on the schedule. On
// SELECTION DAY (Sun 6 Dec 2026) the committee's field is known before CFBD
// lists a game: pass --seeds <file.json> - an array of twelve clubs in seed
// order, or {"1": club, ... "12": club}; a club is a team id, slug, name, short
// name or abbreviation. A hand-entered seed that contradicts CFBD's is a refusal.
// The seeds are stored as team_records.playoff_seed (cfb, season, 'regular'),
// the column MLB's Run reads - it is never overwritten from a partial field.
//
// ON --apply, AFTER THE WRITES: ensureRunRounds(season, { sport: 'cfb' }) opens
// every Run round that is whole. SEAM: the engine (branch run-cfp-engine)
// threads `sport` through lib/run/create.js; until that is merged the second
// argument is ignored and this would open MLB rounds - merge the engine first.
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import {
  STAGES, STAGE_LABEL, GAMES_IN_STAGE, placeGames, validateField, firstRoundPairs,
} from '../lib/football/bracket.js';

const args = process.argv.slice(2);
const PROD = args.includes('--prod');
const APPLY = args.includes('--apply');
const seedsAt = args.indexOf('--seeds');
const SEEDS_FILE = seedsAt >= 0 ? args[seedsAt + 1] : null;
const seasons = args.filter((a, i) => !a.startsWith('--') && !(seedsAt >= 0 && i === seedsAt + 1));
if (!seasons.length) { console.error('REFUSE: name a season, e.g. 2026 (January games belong to the autumn season)'); process.exit(1); }
if (seedsAt >= 0 && !SEEDS_FILE) { console.error('REFUSE: --seeds needs a file'); process.exit(1); }

const url = PROD ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL;
if (!url) { console.error('REFUSE: database url missing in env'); process.exit(1); }
if (PROD && APPLY && process.env.DATABASE_URL !== process.env.PROD_DATABASE_URL) {
  console.error('REFUSE: --prod --apply opens Run rounds through lib/db.js, which reads DATABASE_URL -');
  console.error('and it is not PROD here. Run it as:');
  console.error('  DATABASE_URL="$PROD_DATABASE_URL" node scripts/cfb-postseason-import.mjs --prod --apply <season>');
  process.exit(1);
}
const sql = neon(url);
console.log(`TARGET ${new URL(url).host} | FP ${crypto.createHash('sha256').update(url).digest('hex').slice(0, 12)} | ${APPLY ? 'APPLY' : 'DRY RUN'} | seeds ${SEEDS_FILE ? `hand-entered (${SEEDS_FILE})` : 'from CFBD'}`);

const [league] = await sql`SELECT id FROM leagues WHERE slug = 'cfb' LIMIT 1`;
if (!league) { console.error('REFUSE: no cfb league row'); process.exit(1); }

const norm = (v) => String(v ?? '').trim().toLowerCase();

/** The hand-entered field -> Map(teamId -> seed), every club resolved to exactly one team or REFUSE. */
async function handSeeds() {
  if (!SEEDS_FILE) return null;
  let raw;
  try { raw = JSON.parse(readFileSync(SEEDS_FILE, 'utf8')); } catch (e) { console.error(`REFUSE: cannot read ${SEEDS_FILE}: ${e.message}`); process.exit(1); }
  const entries = Array.isArray(raw) ? raw.map((c, i) => [i + 1, c]) : Object.entries(raw).map(([s, c]) => [Number(s), c]);
  const teams = await sql`SELECT id, slug, name, short_name, abbreviation FROM teams WHERE league_id = ${league.id}`;
  const seedOf = new Map();
  for (const [seed, club] of entries) {
    const want = norm(club);
    const hit = teams.filter((t) => String(t.id) === want || [t.slug, t.name, t.short_name, t.abbreviation].some((x) => norm(x) === want));
    if (hit.length !== 1) { console.error(`REFUSE: seed ${seed} "${club}" matched ${hit.length} clubs${hit.length ? ` (${hit.map((t) => `${t.id}:${t.slug}`).join(', ')})` : ''}`); process.exit(1); }
    seedOf.set(String(hit[0].id), seed);
  }
  const bad = validateField(seedOf);
  if (bad.length) { console.error(`REFUSE: the hand-entered field is not seeds 1-12 once each: ${bad.join('; ')}`); process.exit(1); }
  return seedOf;
}

const hand = await handSeeds();

for (const season of seasons) {
  const rows = await sql`
    SELECT m.id, m.slug, m.stage, m.home_team_id, m.away_team_id, m.status,
           m.metadata->>'cfbd_notes' AS notes, m.metadata->'cfbd_playoff' AS playoff
      FROM matches m
     WHERE m.league_id = ${league.id} AND m.season_year = ${Number(season)} AND m.season_phase = 'POST'
     ORDER BY m.kickoff_at`;
  console.log(`\n${season}: ${rows.length} postseason games in our schedule`);
  const games = rows.map((r) => ({
    id: r.id, slug: r.slug, stage: r.stage, home: r.home_team_id, away: r.away_team_id,
    notes: r.notes, playoff: typeof r.playoff === 'string' ? JSON.parse(r.playoff) : r.playoff,
  }));
  const bySlug = new Map(games.map((g) => [String(g.id), g.slug]));
  if (!games.length && !hand) {
    console.log('  nothing to import - the bracket is not on the schedule yet (pass --seeds on selection day).');
    // A run that found nothing is a run that applied nothing, and says so in the
    // shape the advance job reads - otherwise the daily timer would alert every
    // morning of the weeks before selection day.
    if (APPLY) console.log('\nAPPLIED  staged 0 | seeds 0 | unplaced 0');
    continue;
  }

  const { stages, seeds, unplaced, conflicts, how } = placeGames(games, { seedOf: hand });
  console.log(`  seeds ${seeds.size} clubs${seeds.size === 12 ? '' : '  !! expected 12'} (${hand ? 'hand-entered + CFBD' : 'CFBD'})`);
  for (const c of conflicts) console.log(`  !! SEED CONFLICT ${c}`);

  // A stage already written that differs from what the sources now say is a
  // conflict, never an overwrite: someone staged it by hand or a source moved.
  const toWrite = []; const changed = [];
  for (const g of games) {
    const st = stages.get(String(g.id));
    if (!st) continue;
    if (g.stage == null) toWrite.push({ id: g.id, stage: st });
    else if (g.stage !== st) { unplaced.push({ id: g.id, why: `stored stage ${g.stage}, sources say ${st}` }); changed.push(g.id); }
  }

  const counts = {};
  for (const st of stages.values()) counts[st] = (counts[st] ?? 0) + 1;
  console.log('\n  round                  games');
  for (const st of STAGES) {
    const n = counts[st] ?? 0;
    console.log(`  ${STAGE_LABEL[st].padEnd(22)} ${String(n).padStart(3)}${n && n !== GAMES_IN_STAGE[st] ? `   (a full round has ${GAMES_IN_STAGE[st]})` : ''}`);
  }
  const bySource = {};
  for (const v of how.values()) bySource[v] = (bySource[v] ?? 0) + 1;
  console.log(`  placed by: ${Object.entries(bySource).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing'}`);
  if (seeds.size >= 8) {
    const label = new Map();
    for (const t of await sql`SELECT id, COALESCE(short_name, name) AS n FROM teams WHERE id = ANY(${[...seeds.keys()].map(Number)}::int[])`) label.set(String(t.id), t.n);
    console.log('\n  first round');
    for (const p of firstRoundPairs(seeds)) console.log(`    ${p.seeds[0]} ${label.get(String(p.teams[0])) ?? '?'} v ${p.seeds[1]} ${label.get(String(p.teams[1])) ?? '?'}`);
  }
  if (unplaced.length) {
    console.log('\n  COULD NOT PLACE (left as they are):');
    for (const u of unplaced) console.log(`    ${bySlug.get(String(u.id)) ?? u.id}  [${u.why}]`);
  }
  console.log(`\n  would write ${toWrite.length} stage(s), ${seeds.size} seed(s)`);

  if (!APPLY) { console.log('\nDRY RUN ONLY.\n'); continue; }
  if (conflicts.length) { console.error('REFUSE: the seeds contradict each other (above); nothing was written'); process.exit(1); }

  // STAGES: one UPDATE per game, only where stage IS NULL (the guard is in the WHERE too).
  let staged = 0;
  for (const w of toWrite) {
    const r = await sql`UPDATE matches SET stage = ${w.stage}, updated_at = now() WHERE id = ${w.id} AND stage IS NULL RETURNING id`;
    staged += r.length;
  }

  // SEEDS: team_records.playoff_seed. Update the row that exists; insert one only
  // for a club with none (data_provider 'cfp-import', no record claimed). Seeds
  // of clubs no longer in the field are cleared so a corrected re-run is exact.
  let seeded = 0; let inserted = 0;
  if (seeds.size === 12) {
    const field = [...seeds.keys()].map(Number);
    await sql`UPDATE team_records SET playoff_seed = NULL, updated_at = now()
               WHERE league_id = ${league.id} AND season = ${Number(season)} AND season_type = 'regular'
                 AND playoff_seed IS NOT NULL AND NOT (team_id = ANY(${field}::int[]))`;
    for (const [team, seed] of seeds) {
      const u = await sql`UPDATE team_records SET playoff_seed = ${seed}, updated_at = now()
                           WHERE league_id = ${league.id} AND team_id = ${Number(team)}
                             AND season = ${Number(season)} AND season_type = 'regular' RETURNING id`;
      if (u.length) { seeded += 1; continue; }
      await sql`INSERT INTO team_records (league_id, team_id, season, season_type, playoff_seed, data_provider)
                VALUES (${league.id}, ${Number(team)}, ${Number(season)}, 'regular', ${seed}, 'cfp-import')
                ON CONFLICT (league_id, team_id, season, season_type) DO UPDATE SET playoff_seed = EXCLUDED.playoff_seed`;
      seeded += 1; inserted += 1;
    }
  } else if (seeds.size) {
    console.log(`  seeds NOT written: ${seeds.size} of 12 known (a partial field is never stored)`);
  }
  console.log(`\nAPPLIED  staged ${staged} | seeds ${seeded}${inserted ? ` (${inserted} new team_records rows, no record claimed)` : ''} | unplaced ${unplaced.length}`);

  // THE RUN'S ROUNDS. SEAM: signature (season, { sport }) comes from run-cfp-engine.
  console.log('\n  the run');
  const { ensureRunRounds } = await import('../lib/run/create.js');
  for (const r of await ensureRunRounds(Number(season), { sport: 'cfb' })) {
    const how2 = r.created
      ? `CREATED id=${r.id} · ${r.alive} clubs alive of ${r.clubs} · locks ${String(r.locksAt).slice(0, 16)}`
      : r.id ? `exists id=${r.id}` : `${r.reason}${r.have != null ? ` (${r.have} of ${r.want})` : ''}`;
    console.log(`    ${String(r.round).padEnd(14)} ${how2}`);
  }
}
