// crew/lib/cfpStatus.mjs - cfp-status (no arguments): public availability excerpts for the clubs alive in
// the open (else the next) CFP Run round. The Watcher's ONLY way to read availability (SOUL v1.5.11).
//
// WHAT IT FETCHES: only https://<host><path_prefix> for the entries of crew/cfp-status-allowlist.json, plus at
// most FOLLOW_PER_PAGE article links per page that are THEMSELVES on the list (same host, path under
// one of its path_prefixes or follow-only article_prefixes) and name an alive club or one of its players. GET only, no cookies, no login.
//   - ESPN, never: any host containing "espn" is refused, even if someone adds it to the list.
//   - Redirects are followed by hand (redirect: 'manual'), at most MAX_HOPS, and every hop must be
//     on the list too; a redirect off the list is refused, not followed.
//   - 10 s timeout per request, MAX_BYTES read per page (the rest is dropped), text/html or text/* only.
// OUTPUT: line 1 is ONE line of JSON, [{team, url, fetched_at, excerpt}] - each excerpt is one sentence
// that names an alive club or player AND an availability word (out, doubtful, questionable, opted out,
// will not play, returns ...), with the exact URL it came from. Then zero or more `note: refused|failed
// <reason> <url>` lines, then
//   SUMMARY cfp-status status=ok teams=<n> fetched=<n> refused=<n> failed=<n> excerpts=<n>
// No open or next CFP round (or no alive club) = `[]` and teams=0; nothing is fetched. A page that fails
// is a note, not a setup error: a news site being down is not a crew SETUP ticket. Read only: one SELECT
// through crew_reader, nothing written anywhere.
import { readFileSync } from 'node:fs';
import { parseArgs, requireReaderUrl, SetupError } from './common.mjs';
import { query } from './db.mjs';
import { ROUNDS_SQL } from './cfpRound.mjs';

export const ALLOWLIST_URL = new URL('../cfp-status-allowlist.json', import.meta.url);
export const TIMEOUT_MS = 10_000;
export const MAX_BYTES = 1_500_000;
export const MAX_HOPS = 3;
export const FOLLOW_PER_PAGE = 3;
export const MAX_FETCHES = 40;
export const MAX_EXCERPTS = 80;
const UA = 'sportsvyn-crew-cfp-status/1 (+https://sportsvyn.com)';

/** Drop a body we will not read. Best effort: resolves true when cancelled, false when the stream refused. */
const drop = (body) => Promise.resolve().then(() => body?.cancel?.()).then(() => true, () => false);

export const isEspn = (host) => /espn/i.test(String(host ?? ''));

/** PURE. The allow-list file -> { sites: [{host, path_prefixes, article_prefixes}], refused: [{host, reason}] }.
 *  path_prefixes are fetched as seeds; article_prefixes are on the list for followed links only. */
export function loadAllowlist(doc) {
  const raw = [...(doc?.sites ?? []), ...(doc?.teams ?? [])];
  const sites = []; const refused = [];
  for (const e of raw) {
    const host = String(e?.host ?? '').trim().toLowerCase();
    if (!host) continue; // a team placeholder not filled yet
    if (isEspn(host)) { refused.push({ host, reason: 'espn' }); continue; }
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) { refused.push({ host, reason: 'bad_host' }); continue; }
    const prefixes = (e.path_prefixes ?? []).map(String).filter((p) => p.startsWith('/'));
    const articles = (e.article_prefixes ?? []).map(String).filter((p) => p.startsWith('/'));
    if (prefixes.length) sites.push({ host, path_prefixes: prefixes, article_prefixes: articles });
  }
  return { sites, refused };
}

export function readAllowlist(file = ALLOWLIST_URL) {
  let doc;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new SetupError('cfp-status-allowlist.json missing or not JSON', 'not_found', 'cfp-status-allowlist.json'); }
  return loadAllowlist(doc);
}

/** PURE. Why this URL may NOT be fetched ('espn' | 'not_https' | 'off_list' | 'bad_url'), or null when it may. */
export function refusal(url, sites) {
  let u;
  try { u = new URL(url); } catch { return 'bad_url'; }
  if (isEspn(u.hostname)) return 'espn';
  if (u.protocol !== 'https:') return 'not_https';
  if (u.username || u.password || (u.port && u.port !== '443')) return 'off_list';
  const host = u.hostname.toLowerCase();
  const ok = sites.some((s) => s.host === host && [...s.path_prefixes, ...(s.article_prefixes ?? [])].some((p) => u.pathname.startsWith(p)));
  return ok ? null : 'off_list';
}

/**
 * One guarded GET. -> { ok: true, url, text } | { ok: false, url, reason, kind: 'refused'|'failed' }.
 * `url` in the result is the page actually read (after on-list redirects).
 */
export async function guardedFetch(url, sites, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  let at = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const why = refusal(at, sites);
    if (why) return { ok: false, url: at, kind: 'refused', reason: hop === 0 ? why : `redirect_${why}` };
    let res;
    try {
      res = await fetchImpl(at, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.9' }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      return { ok: false, url: at, kind: 'failed', reason: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : 'unreachable' };
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.('location');
      await drop(res.body); // the body of a redirect is never read
      if (!loc) return { ok: false, url: at, kind: 'failed', reason: `http_${res.status}_no_location` };
      at = new URL(loc, at).toString();
      continue;
    }
    if (!res.ok) { await drop(res.body); return { ok: false, url: at, kind: 'failed', reason: `http_${res.status}` }; }
    const type = String(res.headers?.get?.('content-type') ?? 'text/html');
    if (!/^text\//i.test(type) && !/xhtml|xml/i.test(type)) { await drop(res.body); return { ok: false, url: at, kind: 'failed', reason: 'not_text' }; }
    try {
      return { ok: true, url: at, text: await readCapped(res, maxBytes) };
    } catch (e) {
      return { ok: false, url: at, kind: 'failed', reason: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : 'read_error' };
    }
  }
  return { ok: false, url: at, kind: 'refused', reason: 'too_many_redirects' };
}

async function readCapped(res, maxBytes) {
  if (!res.body?.getReader) return String(await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader(); const dec = new TextDecoder(); let n = 0; let s = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength; s += dec.decode(value, { stream: true });
    if (n >= maxBytes) { await drop(reader); break; } // capped: the rest is never read
  }
  return (s + dec.decode()).slice(0, maxBytes); // a single chunk can overshoot the cap
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—' };
/** PURE. HTML -> plain text, scripts and styles dropped. */
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|td|section|article)>/gi, '. ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m))
    .replace(/\s+/g, ' ')
    .replace(/([.!?])(\s*\.)+/g, '$1')
    .trim();
}

export const AVAILABILITY = /\b(ruled out|out for (the|this|saturday|friday|the game|the season|the playoffs?|the bowl)|(is|are|was|will be|listed as|remains?) out\b|doubtful|questionable|opt(ed|s|ing)? out|opt-out|will not play|won['’]t play|not expected to play|did not travel|season-ending|returns? (from|to)|returning from|cleared to (play|return)|availability report|game-time decision|day-to-day)\b/i;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** PURE. Who an excerpt is about: [{team, re}] built from club names and player names. */
export function matchers(clubs) {
  return clubs.map((c) => {
    const names = [c.name, c.school, ...(c.players ?? [])].filter((n) => n && String(n).length >= 4);
    return { team: c.name ?? c.abbr, re: names.length ? new RegExp(`\\b(${names.map((n) => esc(String(n))).join('|')})\\b`) : null };
  }).filter((m) => m.re);
}

/** PURE. Page text -> [{team, excerpt}], one per qualifying sentence (deduped by text). */
export function excerptsFrom(text, who) {
  const out = []; const seen = new Set();
  for (const raw of String(text).split(/(?<=[.!?])\s+/)) {
    const s = raw.trim();
    if (s.length < 20 || !AVAILABILITY.test(s)) continue;
    for (const m of who) {
      if (!m.re.test(s)) continue;
      const excerpt = s.length > 400 ? `${s.slice(0, 397)}...` : s;
      const key = `${m.team}|${excerpt}`;
      if (!seen.has(key)) { seen.add(key); out.push({ team: m.team, excerpt }); }
    }
  }
  return out;
}

/** PURE. On-list article links on a page whose text or path names an alive club or player. */
export function followLinks(html, base, sites, who, limit = FOLLOW_PER_PAGE) {
  const out = [];
  for (const m of String(html ?? '').matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url; try { url = new URL(m[1], base).toString(); } catch { continue; }
    if (url === base || out.includes(url) || refusal(url, sites)) continue;
    const label = `${htmlToText(m[2])} ${decodeURIComponent(new URL(url).pathname).replace(/[-_/]+/g, ' ')}`;
    if (!who.some((w) => w.re.test(label) || w.re.test(label.replace(/\b\w/g, (c) => c.toUpperCase())))) continue;
    out.push(url);
    if (out.length >= limit) break;
  }
  return out;
}

export const CLUBS_SQL = `WITH r AS (${ROUNDS_SQL}),
  pick AS (SELECT * FROM r ORDER BY (which = 'open') DESC LIMIT 1),
  clubs AS (SELECT (c->>'teamId')::int AS team_id, c->>'abbr' AS abbr, c->>'name' AS name
              FROM pick CROSS JOIN LATERAL jsonb_array_elements(COALESCE(pick.board, '[]'::jsonb)) AS c)
SELECT clubs.team_id, clubs.abbr, COALESCE(clubs.name, t.name) AS name, t.name AS school,
       COALESCE((SELECT jsonb_agg(p.full_name) FROM players p
                  WHERE p.current_team_id = clubs.team_id AND p.position IN ('QB', 'RB', 'WR', 'TE')), '[]'::jsonb) AS players
  FROM clubs LEFT JOIN teams t ON t.id = clubs.team_id`;

/** The run, with everything outside injected so the tests need no network and no DB. */
export async function collect({ clubs, sites, fetchImpl = fetch, now = () => new Date() }) {
  const who = matchers(clubs);
  const notes = []; const items = []; let fetched = 0; let failed = 0; let refused = 0;
  if (!who.length) return { items, notes, fetched, failed, refused };
  const seeds = sites.flatMap((s) => s.path_prefixes.map((p) => `https://${s.host}${p}`));
  const seen = new Set();
  const visit = async (url, follow) => {
    if (seen.has(url) || seen.size >= MAX_FETCHES) return;
    seen.add(url);
    const r = await guardedFetch(url, sites, { fetchImpl });
    if (!r.ok) { if (r.kind === 'refused') refused++; else failed++; notes.push(`note: ${r.kind} ${r.reason} ${r.url}`); return; }
    fetched++;
    const at = now().toISOString();
    for (const e of excerptsFrom(htmlToText(r.text), who)) items.push({ team: e.team, url: r.url, fetched_at: at, excerpt: e.excerpt });
    if (follow) await Promise.all(followLinks(r.text, r.url, sites, who).map((u) => visit(u, false)));
  };
  await Promise.all(seeds.map((u) => visit(u, true)));
  return { items: items.slice(0, MAX_EXCERPTS), notes, fetched, failed, refused };
}

export async function main({ argv, env }) {
  parseArgs(argv, []);
  const url = requireReaderUrl(env);
  const { sites, refused: badEntries } = readAllowlist();
  const rows = await query(url, CLUBS_SQL);
  const clubs = rows.map((r) => ({ abbr: r.abbr, name: r.name, school: r.school, players: Array.isArray(r.players) ? r.players : [] }));
  const res = await collect({ clubs, sites });
  const notes = [...badEntries.map((b) => `note: refused ${b.reason} allow-list entry ${b.host}`), ...res.notes];
  return {
    lines: [JSON.stringify(res.items), ...notes],
    summary: { status: 'ok', teams: clubs.length, fetched: res.fetched, refused: res.refused + badEntries.length, failed: res.failed, excerpts: res.items.length },
    code: 0,
  };
}
