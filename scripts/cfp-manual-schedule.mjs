// scripts/cfp-manual-schedule.mjs - the CFP games BY HAND, when CFBD has not listed them yet.
// DRY RUN BY DEFAULT.
//
//   set -a && . ./.env.local && set +a
//   node scripts/cfp-manual-schedule.mjs games.json                 # dry run, DEV
//   node scripts/cfp-manual-schedule.mjs games.json --prod          # dry run, PROD
//   node scripts/cfp-manual-schedule.mjs games.json --prod --apply  # writes, undo file first
//
// games.json: { "season": 2026, "games": [ { "slot": "R1-8v9", "stage": "first_round",
//   "home": "BYU", "away": "Indiana", "homeSeed": 8, "awaySeed": 9,
//   "kickoff": "2026-12-18T17:00:00-08:00", "venue": "LaVell Edwards Stadium", "bowl": null }, ... ] }
// A club is a team id, slug, name, short name or abbreviation of the cfb league, and must
// resolve to exactly one team. "home"/"away" may be null for a club not known yet (a
// quarterfinal's first-round winner); the kickoff must carry an offset.
//
// WHAT IT WRITES: one matches row per game, external_ids.source = 'manual' and NO
// cfbd_game_id, so lib/gridiron/manualAdopt.js lets CFBD's row take it over IN PLACE
// when CFBD lists it - same match id, no duplicate. metadata carries the round the way
// CFBD would say it (cfbd_notes, and cfbd_playoff with seeds where both are known), so
// scripts/cfb-postseason-import.mjs stages it with no special case.
//
// REFUSES: a slug already taken (re-running is a no-op per game), any CFBD-listed CFP game
// for the season already in the table (then this fallback is not needed), a club that
// does not resolve. --apply writes ~/undo/<date>-cfp-manual-<target>.jsonl BEFORE the
// first insert and appends each inserted id; undo = DELETE those ids.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const NOTES = {
  first_round: 'College Football Playoff First Round',
  quarterfinal: 'College Football Playoff Quarterfinal',
  semifinal: 'College Football Playoff Semifinal',
  final: 'College Football Playoff National Championship',
};

/** PURE. One game's row, from its entry and the resolved team ids. */
export function manualRow(game, { season, homeId, awayId }) {
  const notes = `${NOTES[game.stage]}${game.bowl ? ` at the ${game.bowl}` : ''}`;
  const seeded = game.homeSeed != null && game.awaySeed != null;
  return {
    slug: `cfb-${season}-post-manual-${String(game.slot).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    home_team_id: homeId ?? null,
    away_team_id: awayId ?? null,
    kickoff_at: new Date(game.kickoff).toISOString(),
    venue: game.venue ?? null,
    external_ids: { source: 'manual' },
    metadata: {
      source: 'manual',
      manual_slot: game.slot,
      bowl: game.bowl ?? null,
      kickoff_tbd: false,
      cfbd_notes: notes,
      ...(seeded ? { cfbd_playoff: { competition: 'cfp', round: game.stage, homeSeed: game.homeSeed, awaySeed: game.awaySeed } } : {}),
    },
  };
}

/** PURE. -> an error string or null. */
export function entryProblem(g) {
  if (!g?.slot) return 'no slot';
  if (!NOTES[g.stage]) return `bad stage ${g.stage}`;
  if (!/[+-]\d\d:\d\d$|Z$/.test(String(g.kickoff ?? ''))) return `kickoff without an offset: ${g.kickoff}`;
  if (!Number.isFinite(new Date(g.kickoff).getTime())) return `bad kickoff ${g.kickoff}`;
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const PROD = args.includes('--prod');
  const APPLY = args.includes('--apply');
  if (!file) { console.error('REFUSE: name the games file'); process.exit(1); }
  const url = PROD ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL;
  if (!url) { console.error('REFUSE: database url missing in env'); process.exit(1); }
  const target = PROD ? 'prod' : 'dev';
  const fp = crypto.createHash('sha256').update(url).digest('hex').slice(0, 12);
  console.log(`TARGET ${target} | FP ${fp} | ${APPLY ? 'APPLY' : 'DRY RUN'}`);
  const sql = neon(url);

  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  const season = Number(spec.season);
  const games = spec.games ?? [];
  for (const g of games) { const p = entryProblem(g); if (p) { console.error(`REFUSE: ${g?.slot ?? '?'}: ${p}`); process.exit(1); } }

  const [league] = await sql`SELECT id FROM leagues WHERE slug = 'cfb' LIMIT 1`;
  const listed = await sql`
    SELECT count(*)::int n FROM matches
     WHERE league_id = ${league.id} AND season_year = ${season} AND season_phase = 'POST'
       AND external_ids ? 'cfbd_game_id'
       AND (metadata ? 'cfbd_playoff' OR metadata->>'cfbd_notes' ILIKE '%college football playoff%')`;
  if (listed[0].n > 0) { console.error(`REFUSE: CFBD already lists ${listed[0].n} CFP game(s) for ${season}; the fallback is not needed`); process.exit(1); }

  const teams = await sql`SELECT id, slug, name, short_name, abbreviation FROM teams WHERE league_id = ${league.id}`;
  const norm = (v) => String(v ?? '').trim().toLowerCase();
  const resolve = (club) => {
    if (club == null) return null;
    const hit = teams.filter((t) => String(t.id) === norm(club) || [t.slug, t.name, t.short_name, t.abbreviation].some((x) => norm(x) === norm(club)));
    if (hit.length !== 1) { console.error(`REFUSE: "${club}" matched ${hit.length} clubs`); process.exit(1); }
    return hit[0].id;
  };

  const rows = games.map((g) => ({ g, row: manualRow(g, { season, homeId: resolve(g.home), awayId: resolve(g.away) }) }));
  const taken = new Set((await sql`SELECT slug FROM matches WHERE slug = ANY(${rows.map((r) => r.row.slug)})`).map((r) => r.slug));
  for (const { g, row } of rows) {
    const pt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(row.kickoff_at));
    console.log(`  ${taken.has(row.slug) ? 'EXISTS ' : 'insert '} ${g.slot.padEnd(10)} ${g.stage.padEnd(12)} ${String(g.away ?? 'TBD').padEnd(12)} @ ${String(g.home ?? 'TBD').padEnd(12)} ${pt} PT  ${row.venue ?? ''}`);
  }
  const todo = rows.filter((r) => !taken.has(r.row.slug));
  console.log(`\n  would insert ${todo.length} of ${rows.length}`);
  if (!APPLY) { console.log('DRY RUN ONLY.'); return; }

  const undoDir = path.join(os.homedir(), 'undo');
  fs.mkdirSync(undoDir, { recursive: true });
  const undo = path.join(undoDir, `${new Date().toISOString().slice(0, 10)}-cfp-manual-${target}.jsonl`);
  const fd = fs.openSync(undo, 'a');
  fs.writeSync(fd, `${JSON.stringify({ note: 'undo = DELETE FROM matches WHERE id IN (the ids below)', planned: todo.map((r) => r.row.slug) })}\n`);
  fs.fsyncSync(fd);
  let n = 0;
  for (const { row } of todo) {
    const [r] = await sql`
      INSERT INTO matches (league_id, slug, home_team_id, away_team_id, kickoff_at, status, season_year, season_phase, week, venue, external_ids, metadata)
      VALUES (${league.id}, ${row.slug}, ${row.home_team_id}, ${row.away_team_id}, ${row.kickoff_at}, 'scheduled', ${season}, 'POST', 1,
              ${row.venue}, ${JSON.stringify(row.external_ids)}::jsonb, ${JSON.stringify(row.metadata)}::jsonb)
      ON CONFLICT (slug) DO NOTHING RETURNING id`;
    if (r) { fs.writeSync(fd, `${JSON.stringify({ table: 'matches', id: r.id, slug: row.slug })}\n`); fs.fsyncSync(fd); n += 1; }
  }
  fs.closeSync(fd);
  console.log(`APPLIED  inserted ${n} | undo ${undo}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
