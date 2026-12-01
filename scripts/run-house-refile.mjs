// scripts/run-house-refile.mjs - top the house personas up on ONE Run round, filling EMPTY slots only.
//
//   node --env-file=.env.local scripts/run-house-refile.mjs --contest <id> [--prod] [--apply]
//
// WHY: a slot added after a round was filed (the CFP's second FLEX, 'flex2', 1 Dec) leaves every house
// entry one slot short. lib/house/run.js fileRun is idempotent on an existing entry - it keeps every pick
// it has and fills only the slots that are empty, through saveRunPick (the reader's own door, so the burn,
// the bye and the lock still apply) - and this script is the one-contest way to call it.
//
// DRY RUN BY DEFAULT: lists each house persona's entry and the empty slots, writes nothing. --apply files.
// DEV unless --prod. The target is chosen BEFORE lib/db.js is imported (it reads DATABASE_URL at load), so
// --prod points the whole run at PROD_DATABASE_URL; both come from the environment, and only a fingerprint
// of the target is printed, never a connection string. Refuses a settled round.
import crypto from 'node:crypto';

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

export async function main(argv, env = process.env) {
  let a;
  try { a = parseArgs(argv); } catch (e) { console.error(`REFUSED: ${e.message}`); return 2; }
  const url = env[a.prod ? 'PROD_DATABASE_URL' : 'DATABASE_URL'];
  if (!url) { console.error(`REFUSED: no ${a.prod ? 'PROD_DATABASE_URL' : 'DATABASE_URL'} in the environment`); return 2; }
  process.env.DATABASE_URL = url;
  console.log(`TARGET ${a.prod ? 'prod' : 'dev'} FINGERPRINT ${fingerprint(url)}`);

  const { sql } = await import('../lib/db.js');
  const [contest] = await sql`SELECT * FROM contests WHERE id = ${a.contest} AND game_type = 'run'`;
  if (!contest) { console.error('REFUSED: no such Run contest'); return 2; }
  if (contest.settled === true) { console.error('REFUSED: the round is settled'); return 2; }
  const { runSport, sportOf } = await import('../lib/run/sports.js');
  const spec = runSport(sportOf(contest));

  const { PERSONAS } = await import('../lib/house/personas.js');
  const rows = await sql`
    SELECT u.handle, e.lineup FROM contest_entries e JOIN users u ON u.id = e.user_id
     WHERE e.contest_id = ${a.contest} AND u.is_house = true ORDER BY u.handle`;
  console.log(`contest ${a.contest} (${sportOf(contest)}, round ${contest.meta?.round ?? '?'}) - ${spec.rosterSize} slots: ${spec.slots.join(', ')}`);
  for (const r of rows) {
    const empty = spec.slots.filter((s) => !r.lineup?.[s]);
    console.log(`  ${r.handle}: ${spec.rosterSize - empty.length}/${spec.rosterSize} filled, empty: ${empty.join(', ') || 'none'}`);
  }
  console.log(`  (${PERSONAS.length} personas; those with no entry are filed in full)`);
  if (!a.apply) { console.log('DRY RUN: nothing written. Add --apply to fill the empty slots.'); return 0; }

  const { fileRunRound } = await import('../lib/house/run.js');
  const out = await fileRunRound(contest, { now: new Date() });
  console.log(JSON.stringify(out.filed));
  const bad = Object.values(out.filed).filter((v) => v?.ok === false);
  console.log(bad.length ? `APPLIED with ${bad.length} refused persona(s)` : 'APPLIED.');
  return bad.length ? 2 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`ERROR: ${e.message}`); process.exit(1); });
}
