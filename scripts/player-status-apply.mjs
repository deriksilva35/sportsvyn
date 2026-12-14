// scripts/player-status-apply.mjs - apply ONE approved Watcher "cfp-status" deliverable.
//
//   node scripts/player-status-apply.mjs --target prod --sport cfb|nfl --player <players.id> \
//        --status OUT|Q|OPTED_OUT|ACTIVE --reason "..." --source <url>
//
// Calls lib/run/statusApply.js applyPlayerStatus - the SAME function the /admin/player-status
// action calls - so it writes player_status (source 'admin', updated_by 'watcher') and fires the
// swap alert exactly as the admin page does. NEVER run automatically: only by Derik's hand
// (or on his say-so) after he approves the deliverable. Refuses unless every flag is given,
// including --target dev|prod (prod reads PROD_DATABASE_URL). Prints a fingerprint of the target,
// never the URL.
//
// CREDENTIALS. The approved APPLY line is run as written, from a fresh shell:
//   cd ~/projects/sportsvyn && node scripts/player-status-apply.mjs --target prod ...
// so the script loads .env.local ITSELF, from the repo root this file lives in (not the cwd). A key
// already in the environment wins over the file; nothing is printed but the target's fingerprint.
// --target is still required and is the only thing that picks PROD (PROD_DATABASE_URL) over DEV.
//
// --dry-run (no value): every check, the target fingerprint and the player's CURRENT status, read
// only; writes nothing and sends nothing.
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ENV_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env.local');

/** Fill env from a dotenv file: KEY=value lines, quotes stripped, existing keys never overwritten.
 *  -> the number of keys it set (0 when the file is missing). Never prints a value. */
export function loadEnvFile(file = ENV_FILE, env = process.env) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return 0; throw e; }
  let n = 0;
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || env[m[1]] !== undefined) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[m[1]] = v; n++;
  }
  return n;
}

const REQUIRED = ['target', 'sport', 'player', 'status', 'reason', 'source'];

export function parseFlags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument: ${a}`);
    if (a === '--dry-run') { out['dry-run'] = true; i -= 1; continue; } // the one flag with no value
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
    out[a.slice(2)] = v;
  }
  return out;
}

/** Pure checks; returns an error string or null. */
export function checkFlags(f) {
  for (const k of REQUIRED) if (!f[k] || !String(f[k]).trim()) return `missing --${k}`;
  if (!['dev', 'prod'].includes(f.target)) return '--target must be dev or prod';
  if (!['cfb', 'nfl'].includes(f.sport)) return '--sport must be cfb or nfl';
  if (!/^\d+$/.test(f.player)) return '--player must be a players.id';
  if (!/^https?:\/\/\S+$/.test(f.source)) return '--source must be an http(s) url';
  return null;
}

/** Fingerprint of a connection string (never the string). */
export const fingerprint = (url) => crypto.createHash('sha256').update(String(url)).digest('hex').slice(0, 12);

export async function main(argv, env = process.env) {
  let f;
  try { f = parseFlags(argv); } catch (e) { console.error(`REFUSED: ${e.message}`); return 2; }
  const bad = checkFlags(f);
  if (bad) { console.error(`REFUSED: ${bad}`); return 2; }
  const url = f.target === 'prod' ? env.PROD_DATABASE_URL : env.DATABASE_URL;
  if (!url) { console.error(`REFUSED: no ${f.target === 'prod' ? 'PROD_DATABASE_URL' : 'DATABASE_URL'} in the environment`); return 2; }
  env.DATABASE_URL = url; // lib/db.js reads it at import
  console.log(`TARGET ${f.target} FINGERPRINT ${fingerprint(url)}`);
  const { applyPlayerStatus, normalizeStatus } = await import('../lib/run/statusApply.js');
  if (!normalizeStatus(f.status)) { console.error('REFUSED: bad status'); return 2; }
  if (f['dry-run']) {
    const { statusFor } = await import('../lib/run/status.js');
    const now = (await statusFor(f.sport, [f.player])).get(String(f.player));
    console.log(`DRY RUN player ${f.player} ${now?.status ?? 'active'} -> ${normalizeStatus(f.status)} (no write, no push)`);
    return 0;
  }
  const note = `${f.reason} (${f.source})`;
  const r = await applyPlayerStatus({ sport: f.sport, playerId: f.player, status: f.status, note, by: 'watcher' });
  if (!r.ok) { console.error(`REFUSED: ${r.reason}`); return 2; }
  console.log(`APPLIED player ${f.player} ${r.previous} -> ${r.status} changed=${r.changed} applied=${r.applied} alert_targets=${r.alerted?.targets ?? 0}`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  loadEnvFile();
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`ERROR: ${e.message}`); process.exit(1); });
}
