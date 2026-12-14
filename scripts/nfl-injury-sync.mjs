// scripts/nfl-injury-sync.mjs - the NFL injury sync BY HAND (the scheduled one rides services/daily-tick).
//
//   node scripts/nfl-injury-sync.mjs [--prod] [--apply]
//
// DRY RUN BY DEFAULT: fetches the feed, prints the plan (matched / unmatched / writes, the unmatched
// QB/RB/WR/TE), writes nothing. --apply writes through lib/run/nflInjuries.js (recorded in sync_runs,
// the swap alert on a change into OUT). DEV unless --prod: the target is chosen BEFORE lib/db.js loads.
// Credentials come from the environment (source .env.local); only a fingerprint of the target prints.
const prod = process.argv.includes('--prod');
const apply = process.argv.includes('--apply');
const url = prod ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL;
if (!url) { console.error(`no ${prod ? 'PROD_DATABASE_URL' : 'DATABASE_URL'} in the environment`); process.exit(1); }
process.env.DATABASE_URL = url;
const host = (() => { try { return new URL(url).host.split('.')[0]; } catch { return '?'; } })();
console.log(`target: ${prod ? 'PROD' : 'DEV'} (${host}) ${apply ? 'APPLY' : 'DRY RUN'}`);

const { neon } = await import('@neondatabase/serverless');
const { syncNflInjuries, SOURCE } = await import('../lib/run/nflInjuries.js');
const { recordRun } = await import('../lib/pollers/runRecorder.js');
const sql = neon(url);

const res = apply
  ? await recordRun(sql, { source: SOURCE, kind: 'by_hand', run: () => syncNflInjuries(sql, { apply: true }) })
  : { ok: true, summary: await syncNflInjuries(sql, { apply: false }) };
const s = res.summary ?? {};
console.log(`feed ${s.feedRows} rows · matched ${s.matched} · unmatched ${s.unmatched} · mapped ${s.mapped} · admin kept ${s.adminKept}`);
console.log(`planned ${s.planned} (out ${s.toOut}, q ${s.toQ}, back to active ${s.cleared}) · written ${s.written ?? 0} · alerts ${s.alerts ?? 0}`);
console.log(`unmatched QB/RB/WR/TE (${(s.unmatchedSkill ?? []).length}):`);
for (const u of s.unmatchedSkill ?? []) console.log(`  ${u}`);
if (!res.ok) { console.error(`FAILED: ${res.error}`); process.exit(1); }
console.log(apply ? 'APPLIED.' : 'DRY RUN: nothing written. Add --apply.');
