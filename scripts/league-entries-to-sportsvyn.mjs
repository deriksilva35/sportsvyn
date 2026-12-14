// scripts/league-entries-to-sportsvyn.mjs - EVERY LEAGUE ENTRY ALSO COUNTS IN THE SPORTSVYN CONTEST (Derik, 14 Dec,
// reversing the 7 Dec opt-in): place the league-only entries that already exist, the way a new league entry now goes.
// DRY RUN BY DEFAULT.
//
//   set -a && . ./.env.local && set +a
//   node scripts/league-entries-to-sportsvyn.mjs                    # dry run, DEV: counts + the per-user list
//   node scripts/league-entries-to-sportsvyn.mjs --prod             # dry run, PROD (PROD_DATABASE_URL from the env)
//   node scripts/league-entries-to-sportsvyn.mjs --prod --apply     # writes: undo file first, one transaction per user
//   --users 12,34   only these user ids          --undo <path>   where the undo file goes
//
// THE BRACKET (lib/bracketGame/placements.js): a bracket placed in a league and NOT in the Sportsvyn contest is also
// placed there, when the player has room (cap 5, oldest bracket first); with no room it stays league-only
// (skipped-full). A locked contest places nothing (skipped-locked).
// THE RUN (lib/run/leagueSixes.js), each open, unsettled football round: a league six that is its OWN six and
//   - is EMPTY, with a Sportsvyn six already there -> LINKED to it (linked), unless a started club would move
//     (skipped: game_started);
//   - is EMPTY, no Sportsvyn six -> an empty Sportsvyn six is made and the league six linked (created-as-Sportsvyn);
//   - has PICKS, no Sportsvyn six (or an empty one) -> the league six BECOMES the Sportsvyn six (its picks are
//     copied there, the first one by id) and the league six is linked (created-as-Sportsvyn);
//   - has PICKS and the reader already has a Sportsvyn six with picks -> kept as it is, a deliberate different
//     six (skipped: own six kept).
// A locked round (every club kicked off) writes nothing (skipped: locked). Linked rows are already fine.
// NEVER touched: the house (is_house) and probe (is_probe) users, a settled round, a left row, a preview round.
//
// --apply writes ~/undo/<date>-league-entries-to-sportsvyn-<target>.jsonl BEFORE the first write: one line per
// planned change with what it replaces (undo = delete the placements named, and put each six back as recorded).
// One transaction per user covers all of that user's brackets and sixes; re-running places nothing twice.
//
// THE CREDENTIAL comes from the environment only (DATABASE_URL, or PROD_DATABASE_URL with --prod).

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SV_CAP = 5;
const iso = (d) => new Date(d).toISOString();

/** PURE. One user's league-only brackets (oldest first) -> what happens to each, given their Sportsvyn count. */
export function planBrackets({ entryIds = [], svUsed = 0, cap = SV_CAP, locked = false } = {}) {
  let used = svUsed;
  return entryIds.map((entryId) => {
    if (locked) return { entryId, action: 'skipped-locked' };
    if (used >= cap) return { entryId, action: 'skipped-full' };
    used += 1;
    return { entryId, action: 'placed' };
  });
}

const emptyLineup = (l) => !l || Object.values(l).every((p) => p?.playerId == null);

/**
 * PURE. One reader's OWN league sixes in one round (oldest first: [{ id, lineup, submittedAt }]) and their Sportsvyn
 * six ({ lineup, submittedAt } or null) -> the plan. `blocked(rowLineup, svLineup)` says a started club would move.
 * -> [{ rowId, action: 'linked' | 'created' | 'skipped', why?, svWrite?: 'insert' | 'fill' | null }]
 */
export function planSixes({ rows = [], sv = null, locked = false, blocked = () => false } = {}) {
  let svNow = sv ? { lineup: sv.lineup ?? {}, submittedAt: sv.submittedAt ?? null } : null;
  return rows.map((r) => {
    if (locked) return { rowId: r.id, action: 'skipped', why: 'locked' };
    const mine = !emptyLineup(r.lineup);
    if (!svNow) {
      svNow = { lineup: mine ? r.lineup : {}, submittedAt: mine ? r.submittedAt ?? null : null };
      return { rowId: r.id, action: 'created', svWrite: 'insert', svLineup: svNow.lineup, svSubmittedAt: svNow.submittedAt };
    }
    if (!mine) {
      if (blocked({}, svNow.lineup)) return { rowId: r.id, action: 'skipped', why: 'game_started' };
      return { rowId: r.id, action: 'linked' };
    }
    if (emptyLineup(svNow.lineup)) {
      svNow = { lineup: r.lineup, submittedAt: r.submittedAt ?? null };
      return { rowId: r.id, action: 'created', svWrite: 'fill', svLineup: svNow.lineup, svSubmittedAt: svNow.submittedAt };
    }
    return { rowId: r.id, action: 'skipped', why: 'own six kept' };
  });
}

/**
 * The whole job. `only`: user ids (tests and --users). `season`: the bracket contest's season (default: now's).
 * -> { target, brackets: { placed, skippedFull, skippedLocked }, sixes: { linked, createdAsSportsvyn, skipped: {..} }, users: [...], undoPath }
 */
export async function backfill({ apply = false, now = new Date(), only = null, season = null, undoPath = null, log = () => {} } = {}) {
  const { sql } = await import('../lib/db.js');
  const { bracketContest } = await import('../lib/bracketGame/contest.js');
  const { cfbSeasonOf } = await import('../lib/football/advance.js');
  const { entriesOn, primaryStatements, mirrorPrimary } = await import('../lib/bracketGame/tables.js');
  const { startedTest, roundRefusal, sealedDiffs } = await import('../lib/run/leagueSixes.js');
  const { isFootballSport } = await import('../lib/run/footballScreens.js');
  const { runSport } = await import('../lib/run/sports.js');

  const onlyIds = Array.isArray(only) && only.length ? only.map(Number) : null;
  const users = new Map();                                   // userId -> { id, handle, brackets: [], sixes: [] }
  const userOf = (id, handle) => { if (!users.has(id)) users.set(id, { id, handle, brackets: [], sixes: [] }); return users.get(id); };
  const out = {
    brackets: { placed: 0, skippedFull: 0, skippedLocked: 0 },
    sixes: { linked: 0, createdAsSportsvyn: 0, skipped: { locked: 0, gameStarted: 0, ownSixKept: 0 } },
  };
  const plan = [];                                           // per-change records, in order (the undo file)

  // ---- THE BRACKETS ------------------------------------------------------------------------------------------
  let bc = null;
  if (await entriesOn()) bc = await bracketContest('cfb', season ?? cfbSeasonOf(now));
  if (bc) {
    const locked = now >= new Date(bc.locksAt);
    const rows = await sql`
      SELECT p.user_id, p.entry_id, u.handle FROM bracket_placements p
        JOIN users u ON u.id = p.user_id AND u.is_house IS NOT TRUE AND u.is_probe IS NOT TRUE
        JOIN bracket_entries e ON e.id = p.entry_id
       WHERE p.contest_id = ${bc.id} AND p.league_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM bracket_placements s WHERE s.entry_id = p.entry_id AND s.league_id IS NULL)
         AND (${onlyIds}::int[] IS NULL OR p.user_id = ANY(${onlyIds}::int[]))
       GROUP BY p.user_id, p.entry_id, u.handle, e.created_at
       ORDER BY p.user_id, e.created_at, p.entry_id`;
    const byUser = new Map();
    for (const r of rows) { const k = Number(r.user_id); if (!byUser.has(k)) byUser.set(k, { handle: r.handle, ids: [] }); byUser.get(k).ids.push(Number(r.entry_id)); }
    const used = byUser.size ? await sql`
      SELECT user_id, count(*)::int AS n FROM bracket_placements
       WHERE contest_id = ${bc.id} AND league_id IS NULL AND user_id = ANY(${[...byUser.keys()]}::int[]) GROUP BY user_id` : [];
    const usedBy = new Map(used.map((r) => [Number(r.user_id), r.n]));
    for (const [uid, { handle, ids }] of byUser) {
      const steps = planBrackets({ entryIds: ids, svUsed: usedBy.get(uid) ?? 0, cap: SV_CAP, locked });
      const u = userOf(uid, handle);
      for (const s of steps) {
        u.brackets.push(s);
        if (s.action === 'placed') out.brackets.placed += 1;
        else if (s.action === 'skipped-full') out.brackets.skippedFull += 1;
        else out.brackets.skippedLocked += 1;
        if (s.action === 'placed') plan.push({ kind: 'bracket_placement', contestId: bc.id, userId: uid, entryId: s.entryId });
      }
    }
  }

  // ---- THE SIXES ----------------------------------------------------------------------------------------------
  const contests = (await sql`
    SELECT id, sport, board, meta, week, settled, opens_at, season_year FROM contests
     WHERE game_type = 'run' AND NOT settled AND opens_at <= ${iso(now)}
       AND COALESCE((meta->>'preview')::boolean, false) = false
     ORDER BY id`).filter((c) => isFootballSport(c.sport));
  const sixPlan = [];                                        // { contest, userId, steps, rows }
  for (const c of contests) {
    const { games, started } = await startedTest(c, now);
    const locked = (await roundRefusal(c, now, games)) != null;
    const slots = runSport(c.sport).slots;
    const rows = await sql`
      SELECT s.id, s.user_id, s.league_id, s.lineup, s.submitted_at, u.handle FROM run_league_sixes s
        JOIN users u ON u.id = s.user_id AND u.is_house IS NOT TRUE AND u.is_probe IS NOT TRUE
       WHERE s.contest_id = ${c.id} AND s.left_at IS NULL AND NOT s.linked
         AND (${onlyIds}::int[] IS NULL OR s.user_id = ANY(${onlyIds}::int[]))
       ORDER BY s.user_id, s.id`;
    if (!rows.length) continue;
    const svRows = await sql`SELECT user_id, lineup, submitted_at FROM contest_entries WHERE contest_id = ${c.id} AND user_id = ANY(${[...new Set(rows.map((r) => Number(r.user_id)))]}::int[])`;
    const svBy = new Map(svRows.map((r) => [Number(r.user_id), r]));
    const byUser = new Map();
    for (const r of rows) { const k = Number(r.user_id); if (!byUser.has(k)) byUser.set(k, { handle: r.handle, rows: [] }); byUser.get(k).rows.push({ id: Number(r.id), leagueId: Number(r.league_id), lineup: r.lineup ?? {}, submittedAt: r.submitted_at }); }
    for (const [uid, { handle, rows: mine }] of byUser) {
      const svRow = svBy.get(uid) ?? null;
      const steps = planSixes({
        rows: mine, sv: svRow ? { lineup: svRow.lineup ?? {}, submittedAt: svRow.submitted_at } : null, locked,
        blocked: (a, b) => sealedDiffs(a, b, started, slots).length > 0,
      });
      const u = userOf(uid, handle);
      steps.forEach((s, i) => {
        const row = mine[i];
        u.sixes.push({ contestId: c.id, leagueId: row.leagueId, ...s });
        if (s.action === 'linked') out.sixes.linked += 1;
        else if (s.action === 'created') out.sixes.createdAsSportsvyn += 1;
        else if (s.why === 'locked') out.sixes.skipped.locked += 1;
        else if (s.why === 'game_started') out.sixes.skipped.gameStarted += 1;
        else out.sixes.skipped.ownSixKept += 1;
        if (s.action !== 'skipped') {
          plan.push({
            kind: 'run_six', contestId: c.id, userId: uid, rowId: row.id, leagueId: row.leagueId, action: s.action,
            was: { linked: false, lineup: row.lineup, submittedAt: row.submittedAt ?? null },
            svBefore: svRow ? { lineup: svRow.lineup ?? {}, submittedAt: svRow.submitted_at ?? null } : null,
          });
        }
      });
      sixPlan.push({ contest: c, userId: uid, steps, rows: mine });
    }
  }

  const result = { ...out, users: [...users.values()].sort((a, b) => a.id - b.id), undoPath: null, applied: false };
  if (!apply) return result;

  // ---- APPLY: the undo file first, then one transaction per user ---------------------------------------------
  const target = process.env.DATABASE_URL === process.env.PROD_DATABASE_URL ? 'prod' : 'dev';
  const file = undoPath ?? path.join(os.homedir(), 'undo', `${iso(now).slice(0, 10)}-league-entries-to-sportsvyn-${target}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, [{ kind: 'header', at: iso(now), target, note: 'undo: DELETE the bracket_placements named (league_id IS NULL) and restore each run_six as recorded' }, ...plan].map((r) => JSON.stringify(r)).join('\n') + '\n');
  result.undoPath = file;
  result.applied = true;

  const userIds = [...new Set([...result.users.map((u) => u.id)])];
  for (const uid of userIds) {
    const stmts = [];
    const u = users.get(uid);
    const placed = (u.brackets ?? []).filter((s) => s.action === 'placed');
    if (placed.length && bc) {
      stmts.push(sql`SELECT pg_advisory_xact_lock(${Number(bc.id)}, ${Number(uid)})`);
      for (const s of placed) {
        stmts.push(sql`
          INSERT INTO bracket_placements (entry_id, contest_id, user_id, league_id)
          SELECT ${s.entryId}, ${bc.id}, ${uid}, NULL
           WHERE (SELECT count(*) FROM bracket_placements WHERE contest_id = ${bc.id} AND user_id = ${uid} AND league_id IS NULL) < ${SV_CAP}
          ON CONFLICT DO NOTHING`);
      }
      stmts.push(...primaryStatements(bc.id, uid));
    }
    for (const sp of sixPlan.filter((x) => x.userId === uid)) {
      sp.steps.forEach((s, i) => {
        if (s.action === 'skipped') return;
        const row = sp.rows[i];
        if (s.svWrite === 'insert') {
          stmts.push(sql`
            INSERT INTO contest_entries (contest_id, user_id, lineup, submitted_at)
            VALUES (${sp.contest.id}, ${uid}, ${JSON.stringify(s.svLineup ?? {})}::jsonb, ${s.svSubmittedAt ?? null})
            ON CONFLICT (contest_id, user_id) DO NOTHING`);
        } else if (s.svWrite === 'fill') {
          stmts.push(sql`
            UPDATE contest_entries SET lineup = ${JSON.stringify(s.svLineup ?? {})}::jsonb, submitted_at = ${s.svSubmittedAt ?? null}, updated_at = now()
             WHERE contest_id = ${sp.contest.id} AND user_id = ${uid} AND lineup = '{}'::jsonb`);
        }
        stmts.push(sql`
          UPDATE run_league_sixes SET linked = true, lineup = '{}'::jsonb, submitted_at = NULL, updated_at = now()
           WHERE id = ${row.id} AND NOT linked AND left_at IS NULL`);
      });
    }
    if (!stmts.length) continue;
    await sql.transaction(stmts);
    if (placed.length && bc) await mirrorPrimary(bc.id, uid);
    log(`applied user ${uid}`);
  }
  return result;
}

/** PURE. The printed report. */
export function report(r, { target = 'dev', applied = false } = {}) {
  const L = [];
  L.push(`TARGET ${target} | ${applied ? 'APPLIED' : 'DRY RUN (nothing written)'}`);
  L.push(`BRACKETS  placed ${r.brackets.placed} | skipped-full ${r.brackets.skippedFull} | skipped-locked ${r.brackets.skippedLocked}`);
  L.push(`SIXES     linked ${r.sixes.linked} | created-as-Sportsvyn ${r.sixes.createdAsSportsvyn} | skipped ${r.sixes.skipped.locked + r.sixes.skipped.gameStarted + r.sixes.skipped.ownSixKept}`
    + ` (locked ${r.sixes.skipped.locked}, game started ${r.sixes.skipped.gameStarted}, own six kept ${r.sixes.skipped.ownSixKept})`);
  L.push(`USERS     ${r.users.length}`);
  for (const u of r.users) {
    const b = u.brackets.map((s) => `${s.entryId}:${s.action}`).join(' ');
    const x = u.sixes.map((s) => `c${s.contestId}/L${s.leagueId}:${s.action}${s.why ? `(${s.why})` : ''}`).join(' ');
    L.push(`  user ${u.id} @${u.handle ?? '?'}${b ? ` | brackets ${b}` : ''}${x ? ` | sixes ${x}` : ''}`);
  }
  if (r.undoPath) L.push(`UNDO FILE ${r.undoPath}`);
  return L.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const PROD = args.includes('--prod');
  const APPLY = args.includes('--apply');
  const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
  const url = PROD ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL;
  if (!url) { console.error('REFUSE: database url missing in env'); process.exit(1); }
  if (!PROD && process.env.PROD_DATABASE_URL && url === process.env.PROD_DATABASE_URL) { console.error('REFUSE: DATABASE_URL is PROD; pass --prod on purpose'); process.exit(1); }
  process.env.DATABASE_URL = url;                            // lib/db.js reads this at import
  const target = PROD ? 'prod' : 'dev';
  console.log(`TARGET ${target} | FP ${crypto.createHash('sha256').update(url).digest('hex').slice(0, 12)} | ${APPLY ? 'APPLY' : 'DRY RUN'}`);
  const only = val('--users') ? val('--users').split(',').map(Number).filter(Number.isInteger) : null;
  const r = await backfill({ apply: APPLY, only, undoPath: val('--undo'), log: console.log });
  console.log(report(r, { target, applied: r.applied }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
