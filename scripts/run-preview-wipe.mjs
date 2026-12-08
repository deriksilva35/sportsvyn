// scripts/run-preview-wipe.mjs - remove ONE settled Run PREVIEW round and everything hanging off it,
// so a TEST round leaves nothing behind.
//
//   node scripts/run-preview-wipe.mjs --contest <id> [--prod] [--apply]
//
// DRY RUN BY DEFAULT: prints the contest and a row count per table, deletes nothing. DEV unless --prod
// (PROD_DATABASE_URL); DEV reads DATABASE_URL. Both come from the environment, loaded from the repo's
// .env.local by the same loader scripts/player-status-apply.mjs uses (a key already in the environment
// wins). Only a fingerprint of the target is printed, never a connection string.
//
// REFUSES unless the contest is game_type = 'run' AND meta.preview = true AND settled = true. There is
// no flag to override that: a live preview, and every real round, is out of reach by construction.
//
// WHAT HANGS OFF A RUN CONTEST (read off the catalog, not guessed):
//   * every table with a foreign key to contests(id) - found in pg_constraint at run time, so a table
//     added by a later migration is covered without editing this file. Today: contest_entries (picks,
//     rosters, scores, house entries), live_board_snapshots, draft_contest_boards.
//   * the push send-once ledgers, keyed by the contest id inside an event string (no FK):
//       sync_runs  (source 'push', summary->>'eventId')   and   push_sends (event_key)
//     for run-open:<id>, run-settled:<id>, run-reminder:<id>:<day>, run-swap:<id>:<player>:<v>.
//   NEVER a league: player_leagues, league_members, join codes and invite tokens survive (KEEP, refused
//   if a league table ever gains an FK to contests).
//   Derived, so nothing to delete: the burn (usedPlayers reads contest_entries), board ranks and league
//   standings (lib/leagues/results.js reads contests + contest_entries), alerts (computed per send).
//
// --apply: writes ~/undo/<UTC date>-run-preview-wipe-<id>-<target>.jsonl FIRST - every row it will
// delete, one JSON line each ({"table":..., "row":{...}}) - fsyncs it, then deletes in ONE transaction,
// children first, the contest last. A failed write of the undo file stops the run before any delete.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { loadEnvFile } from './player-status-apply.mjs';

export const fingerprint = (url) => crypto.createHash('sha256').update(String(url)).digest('hex').slice(0, 12);

export function parseArgs(argv) {
  const out = { prod: false, apply: false, contest: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--prod') out.prod = true;
    else if (a === '--apply') out.apply = true;
    else if (a === '--contest') { out.contest = argv[i + 1]; i += 1; }
    else throw new Error(`unexpected argument: ${a}`);
  }
  if (!/^\d+$/.test(String(out.contest ?? ''))) throw new Error('--contest <id> is required (a number)');
  out.contest = Number(out.contest);
  return out;
}

/** Pure: the three gates. -> an error string, or null when the contest may be wiped. */
export function refusal(c) {
  if (!c) return 'no such contest';
  if (c.game_type !== 'run') return `not a Run round (game_type=${c.game_type})`;
  if (c.meta?.preview !== true) return 'not a preview round (meta.preview is not true)';
  if (c.settled !== true) return 'round is not settled';
  return null;
}

// Event strings the push ledgers key a Run round by (lib/push, app/api/cron/run-*).
const eventPatterns = (id) => ({ exact: [`run-open:${id}`, `run-settled:${id}`], like: `run-reminder:${id}:%`, swap: `run-swap:${id}:%` });

// LEAGUES SURVIVE A WIPE (Derik, 3 Dec: testers must not have to rejoin). No league table references
// contests today (player_leagues, league_members, league_events, league_removals, player_league_games
// hang off player_leagues / users), so a wipe never reaches them; this REFUSES if a future FK changes that.
export const KEEP = /(^|\.)(player_leagues|player_league_\w+|league_\w+)$/;

// ONE LEAGUE TABLE MAY HANG OFF contests: league_bracket_settings (migration 160) holds a league's bracket rules
// keyed by (league, BRACKET contest). A wipe only ever takes a settled Run round (refusal() above), which has no
// such row, and the league itself is never touched; the table is left out of the plan.
export const LEAGUE_CHILD_OK = new Set(['public.league_bracket_settings']);

/** Tables with a single-column FK to contests(id), read off the catalog. */
export async function childTables(sql) {
  const rows = await sql.query(`
    SELECT format('%I.%I', n.nspname, c.relname) AS tbl, a.attname AS col, array_length(k.conkey, 1) AS width
      FROM pg_constraint k
      JOIN pg_class c ON c.oid = k.conrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
     WHERE k.contype = 'f' AND k.confrelid = 'public.contests'::regclass
     ORDER BY 1`);
  const leagues = rows.filter((r) => KEEP.test(r.tbl) && !LEAGUE_CHILD_OK.has(r.tbl));
  if (leagues.length) throw new Error(`a league table now references contests (${leagues.map((r) => r.tbl).join(', ')}): a wipe would reach leagues; refused`);
  const multi = rows.filter((r) => r.width !== 1);
  if (multi.length) throw new Error(`multi-column FK to contests on ${multi.map((r) => r.tbl).join(', ')}; extend the script`);
  return rows.filter((r) => !LEAGUE_CHILD_OK.has(r.tbl)).map((r) => ({ table: r.tbl.replace(/^public\./, ''), qualified: r.tbl, col: r.col }));
}

/**
 * The delete plan, children first, contest last: [{ table, select, del, params }]. `select` returns
 * { row } (to_jsonb) for the undo file; `del` is the DELETE; both take `params`.
 */
export async function buildPlan(sql, id) {
  const ev = eventPatterns(id);
  const plan = (await childTables(sql)).map((t) => ({
    table: t.table,
    select: `SELECT to_jsonb(t) AS row FROM ${t.qualified} t WHERE t.${t.col} = $1`,
    del: `DELETE FROM ${t.qualified} WHERE ${t.col} = $1`,
    params: [id],
  }));
  plan.push({
    table: 'push_sends',
    select: 'SELECT to_jsonb(t) AS row FROM push_sends t WHERE t.event_key = ANY($1) OR t.event_key LIKE $2 OR t.event_key LIKE $3',
    del: 'DELETE FROM push_sends WHERE event_key = ANY($1) OR event_key LIKE $2 OR event_key LIKE $3',
    params: [ev.exact, ev.like, ev.swap],
  });
  plan.push({
    table: 'sync_runs',
    select: "SELECT to_jsonb(t) AS row FROM sync_runs t WHERE t.source = 'push' AND (t.summary->>'eventId' = ANY($1) OR t.summary->>'eventId' LIKE $2 OR t.summary->>'eventId' LIKE $3)",
    del: "DELETE FROM sync_runs WHERE source = 'push' AND (summary->>'eventId' = ANY($1) OR summary->>'eventId' LIKE $2 OR summary->>'eventId' LIKE $3)",
    params: [ev.exact, ev.like, ev.swap],
  });
  plan.push({
    table: 'contests',
    select: 'SELECT to_jsonb(t) AS row FROM contests t WHERE t.id = $1',
    del: 'DELETE FROM contests WHERE id = $1',
    params: [id],
  });
  return plan;
}

export const undoPath = (id, target, now = new Date(), home = os.homedir()) =>
  path.join(home, 'undo', `${now.toISOString().slice(0, 10)}-run-preview-wipe-${id}-${target}.jsonl`);

/**
 * Do it. `sql` is a neon() client for the target. -> { ok, reason?, counts, undoFile?, deleted? }.
 * `log` receives the human lines. Never prints a connection string.
 */
export async function wipe({ sql, contestId, target = 'dev', apply = false, now = new Date(), home = os.homedir(), log = console.log }) {
  const [c] = await sql.query('SELECT id, game_type, sport, season_year, puzzle_date, settled, meta FROM contests WHERE id = $1', [contestId]);
  const why = refusal(c);
  if (why) { log(`REFUSED: contest ${contestId}: ${why}`); return { ok: false, reason: why, counts: {} }; }
  log(`contest ${c.id}: run/${c.sport} season ${c.season_year} day ${c.puzzle_date ?? '-'} label "${c.meta?.label ?? ''}" (preview, settled)`);

  const plan = await buildPlan(sql, contestId);
  const rows = [];
  const counts = {};
  for (const step of plan) {
    const got = (await sql.query(step.select, step.params)).map((r) => r.row);
    counts[step.table] = got.length;
    for (const row of got) rows.push({ table: step.table, row });
  }
  log(`${apply ? 'WILL DELETE' : 'WOULD DELETE'} (children first):`);
  for (const step of plan) log(`  ${step.table.padEnd(24)} ${counts[step.table]}`);
  if (!apply) { log('DRY RUN: nothing written, nothing deleted. Add --apply to delete.'); return { ok: true, applied: false, counts }; }

  // UNDO FILE FIRST: every row, one line each, fsynced before the first delete.
  const file = undoPath(contestId, target, now, home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    for (const r of rows) fs.writeSync(fd, `${JSON.stringify(r)}\n`);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  log(`undo file: ${file} (${rows.length} rows)`);

  // ONE transaction, children first. Neon's HTTP driver runs the batch atomically.
  await sql.transaction((txn) => plan.map((s) => txn.query(s.del, s.params)));

  const left = {};
  for (const step of plan) left[step.table] = (await sql.query(step.select, step.params)).length;
  const remaining = Object.values(left).reduce((a, b) => a + b, 0);
  log(remaining === 0 ? 'APPLIED: every row gone.' : `APPLIED but rows remain: ${JSON.stringify(left)}`);
  return { ok: remaining === 0, applied: true, counts, undoFile: file, remaining: left };
}

export async function main(argv, env = process.env) {
  let a;
  try { a = parseArgs(argv); } catch (e) { console.error(`REFUSED: ${e.message}`); return 2; }
  const key = a.prod ? 'PROD_DATABASE_URL' : 'DATABASE_URL';
  const url = env[key];
  if (!url) { console.error(`REFUSED: no ${key} in the environment`); return 2; }
  const target = a.prod ? 'prod' : 'dev';
  console.log(`TARGET ${target} FINGERPRINT ${fingerprint(url)}`);
  const r = await wipe({ sql: neon(url), contestId: a.contest, target, apply: a.apply });
  return r.ok ? 0 : 2;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  loadEnvFile();
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`ERROR: ${e.message}`); process.exit(1); });
}
