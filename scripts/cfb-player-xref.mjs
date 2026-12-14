#!/usr/bin/env node
// scripts/cfb-player-xref.mjs - fill players.external_ids.bdl_ncaaf (BDL -> CFBD identity).
//
// Source: the BDL identities already in cfb_live_player_lines (migration 080), so
// NO BDL API call is made and no rate limit is touched. A club whose games never
// went through the live overlay is simply not covered (reported as zero identities).
//
// Usage:
//   set -a && . ./.env.local && set +a
//   node scripts/cfb-player-xref.mjs                    # dry run, AP top 12, current season
//   node scripts/cfb-player-xref.mjs --top 25 --season 2026
//   node scripts/cfb-player-xref.mjs --all              # every club
//   node scripts/cfb-player-xref.mjs --team-ids 12,40   # explicit clubs
//   node scripts/cfb-player-xref.mjs --apply            # writes (batched, resumable)
//
// TARGET is whatever DATABASE_URL points at (no --prod flag, no URL in this
// file); the fingerprint printed first identifies it without echoing it. To hit
// PROD: export DATABASE_URL="$PROD_DATABASE_URL". Applying to PROD needs Derik's
// go and migration 155 already applied there.

import crypto from 'node:crypto';
import { sql } from '../lib/db.js';
import { runXref, topTeamIds } from '../lib/cfb/playerXref.js';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const apply = args.includes('--apply');
const all = args.includes('--all');
const season = Number(flag('--season') ?? new Date().getUTCFullYear());
const top = Number(flag('--top') ?? 12);

if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set.'); process.exit(1); }
const fp = crypto.createHash('sha256').update(String(process.env.DATABASE_URL)).digest('hex').slice(0, 12);
console.log('='.repeat(70));
console.log(`TARGET       ${new URL(process.env.DATABASE_URL).host}`);
console.log(`FINGERPRINT  ${fp}`);
console.log(`WRITES       ${apply ? 'YES - --apply given' : 'NO - dry run'}`);

let teamIds = null;
if (flag('--team-ids')) teamIds = flag('--team-ids').split(',').map(Number);
else if (!all) teamIds = await topTeamIds(sql, season, top);
console.log(`SCOPE        ${teamIds ? `${teamIds.length} clubs (${flag('--team-ids') ? 'explicit' : `AP top ${top}, ${season}`})` : 'all clubs'}`);
console.log('='.repeat(70));
if (teamIds && !teamIds.length) { console.error('No clubs in scope (no AP ranks for that season?).'); process.exit(1); }

const r = await runXref(sql, { teamIds, apply });
const pct = (n) => (r.identities ? `${((100 * n) / r.identities).toFixed(1)}%` : 'n/a');
console.log(`identities (BDL, distinct id+club)  ${r.identities}`);
console.log(`candidate players (CFBD)             ${r.players}`);
console.log(`matched     ${r.matched.length}  (${pct(r.matched.length)})`);
console.log(`already     ${r.already.length}  (${pct(r.already.length)})`);
console.log(`ambiguous   ${r.ambiguous.length}  (${pct(r.ambiguous.length)})   skipped`);
console.log(`conflicts   ${r.conflicts.length}  skipped (two BDL ids -> one player)`);
console.log(`unmatched   ${r.unmatched.length}  (${pct(r.unmatched.length)})`);
const show = (label, rows, f) => { if (rows.length) { console.log(`\n${label} (first 10):`); rows.slice(0, 10).forEach((x) => console.log('  ' + f(x))); } };
show('AMBIGUOUS', r.ambiguous, (x) => `bdl ${x.bdlId} ${x.name} [${x.position ?? '?'} #${x.jersey ?? '?'}] team ${x.teamId} -> players ${x.candidates.join(',')}${x.reason ? ` (${x.reason})` : ''}`);
show('CONFLICTS', r.conflicts, (x) => `bdl ${x.bdlId} ${x.name} -> players ${x.playerId}`);
show('UNMATCHED', r.unmatched, (x) => `bdl ${x.bdlId} ${x.name} [${x.position ?? '?'} #${x.jersey ?? '?'}] team ${x.teamId}`);
console.log(`\nWRITTEN ${r.written}${apply ? '' : ' (dry run)'}`);
