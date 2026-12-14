// crew/lib/cfpStatus.mjs - cfp-status (no arguments): public availability excerpts for the clubs alive in
// the open (else the next) CFP Run round. The Watcher's ONLY way to read availability (SOUL v1.5.11).
// Spec approved by CrewOS ops (watcher-1.5.11 v3).
//
// WHAT IT FETCHES - ONLY the urls in ~/crew/cfp-status.allowlist.json (repo: crew/cfp-status.allowlist.example.json,
// no live hosts; ops fills and reviews it):
//   - HTTPS GET only. No cookies (credentials 'omit', no Cookie header), no logins, no crawling: no link
//     is ever followed; a url whose `team` is not alive this round is not fetched at all.
//   - Redirects are handled by hand (redirect: 'manual'); a redirect may go only to an https URL on a
//     host that is on the list, at most 3 hops. Anything else is refused, not followed.
//   - espn.com and every subdomain are refused, listed or not (the url, a redirect, or the list entry).
//   - robots.txt is honoured for user-agent `sportsvyn-crew-cfp-status` (else `*`), longest match wins, Allow
//     beats Disallow on a tie. 404 = no robots = allowed; any other failure (5xx, timeout, refused) = that host
//     disallowed.
//   - ROBOTS CACHE (ops review, option a, 7 Dec 2026): each host's robots.txt answer is kept in
//     ~/crew/cache/robots/<host> (JSON {host, fetched_at, state, body}; CREW_ROBOTS_CACHE_DIR overrides).
//     state ok (the body) or none (404) is reused for 24 h; a failed fetch is cached as state unknown for
//     1 h and an unknown host is DISALLOWED - a cache entry never turns an error into an allow. A cache hit
//     is not a request and does not count toward run_fetches; a fetch does. A run stopped by a cap caches
//     nothing for the host it was on. 17 hosts used to spend 17 of the 25 fetches on robots.txt every run.
// CAPS (configurable under "caps" in the allow-list file; defaults):
//   page_bytes       1 MB     a page is read up to this many bytes; the rest is dropped (logged cap_page_bytes)
//   page_timeout_ms  10 s     per request, connect + headers + body
//   run_fetches      25       requests per run, robots.txt included (logged cap_run_fetches)
//   run_ms           90 s     wall clock per run; no request starts after it, one in flight is aborted
//                             (at most 95 s: the runner's own deadline for this script is 100 s)
// LOG: every fetch, refusal and cap hit is one JSON line appended to $CREW_LOG_DIR/cfp-status.log
// (default ~/crew/logs/cfp-status.log of the crew user; the directory is created if missing).
// OUTPUT: line 1 is ONE line of JSON, [{team, url, fetched_at, excerpt}] - plain-text sentences (no HTML)
// that name an alive club or one of its QB/RB/WR/TE players AND an availability word (out, doubtful,
// questionable, opted out, will not play, returns ...), each with the exact URL read. Line 2 is
//   missed: {candidates, checked: [<= 20 players], skipped, next_skipped: [5 names]}     (window scope: the round)
// line 3 is
//   missed_by_match: {<match_id>: {teams, candidates, checked, skipped, next_skipped}}  (prelock scope: one match)
// (see MISSED GAMES below), then
//   SUMMARY cfp-status status=ok teams=<n> urls=<n> fetched=<n> refused=<n> failed=<n> capped=<n> excerpts=<n> missed=<n> missed_checked=<n>
//           hosts_checked=<n>/<m> pages_fetched=<n>
// hosts_checked: hosts whose robots answer this run reached (cache or fetch) / hosts of the urls in scope this run
// (all listed hosts while every club is alive; a capped run shows fewer). pages_fetched: page requests made
// (robots.txt not included; redirect hops are requests).
// No open/next CFP round = `[]`, teams=0, nothing fetched. A page that fails is logged, not exit 2 (a news
// site down is not a crew SETUP ticket); a missing or bad allow-list file IS exit 2. Read only: SELECTs
// through crew_reader; nothing written but the log line.
import { readFileSync, appendFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseArgs, requireReaderUrl, SetupError } from './common.mjs';
import { query } from './db.mjs';
import { ROUNDS_SQL, MATCHES_SQL } from './cfpRound.mjs';
import { availabilityOf } from './footballAvailability.mjs';

export const ALLOWLIST_FILE = 'cfp-status.allowlist.json';
export const DEFAULT_CAPS = Object.freeze({ page_bytes: 1_000_000, page_timeout_ms: 10_000, run_fetches: 25, run_ms: 90_000 });
export const MAX_HOPS = 3;
export const RUN_MS_MAX = 95_000;
export const UA_TOKEN = 'sportsvyn-crew-cfp-status';
const UA = `${UA_TOKEN}/1 (+https://sportsvyn.com)`;

/** espn.com and every subdomain (and any espn.* host). */
export const isEspn = (host) => /(^|\.)espn\.[a-z.]+$/i.test(String(host ?? '').replace(/\.$/, '')) || /(^|\.)espn(cdn)?\.com$/i.test(String(host ?? ''));

// ---------------------------------------------------------------------------------------------------
// The allow-list.
// ---------------------------------------------------------------------------------------------------
/** PURE. The file -> { urls: [{team, url}], hosts: Set, caps, refused: [{url, reason}] }. */
export function loadAllowlist(doc) {
  const urls = []; const refused = []; const hosts = new Set();
  for (const e of doc?.urls ?? []) {
    let u; try { u = new URL(String(e?.url ?? '')); } catch { refused.push({ url: String(e?.url ?? ''), reason: 'bad_url' }); continue; }
    if (isEspn(u.hostname)) { refused.push({ url: u.toString(), reason: 'espn' }); continue; }
    if (u.protocol !== 'https:' || u.username || u.password) { refused.push({ url: u.toString(), reason: 'not_https' }); continue; }
    urls.push({ team: e.team ?? null, url: u.toString() });
    hosts.add(u.hostname.toLowerCase());
  }
  const caps = { ...DEFAULT_CAPS };
  for (const k of Object.keys(DEFAULT_CAPS)) {
    const v = Number(doc?.caps?.[k]);
    if (Number.isInteger(v) && v > 0) caps[k] = v;
  }
  caps.run_ms = Math.min(caps.run_ms, RUN_MS_MAX); // the CLI deadline (cli.mjs, 100 s) must stay above it
  return { urls, hosts, caps, refused };
}

export function readAllowlist(env = process.env) {
  const file = path.join(env.CREW_HOME ?? path.join(homedir(), 'crew'), ALLOWLIST_FILE);
  let doc;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new SetupError(`${ALLOWLIST_FILE} missing or not JSON (~/crew)`, 'not_found', ALLOWLIST_FILE); }
  return loadAllowlist(doc);
}

/** PURE. Why this URL may NOT be requested ('espn' | 'not_https' | 'off_list' | 'bad_url'), or null. */
export function refusal(url, hosts) {
  let u;
  try { u = new URL(url); } catch { return 'bad_url'; }
  if (isEspn(u.hostname)) return 'espn';
  if (u.protocol !== 'https:') return 'not_https';
  if (u.username || u.password || (u.port && u.port !== '443')) return 'off_list';
  return hosts.has(u.hostname.toLowerCase()) ? null : 'off_list';
}

// ---------------------------------------------------------------------------------------------------
// robots.txt.
// ---------------------------------------------------------------------------------------------------
/** PURE. robots.txt text -> the rules for our agent: [{allow: bool, path}] (our group, else '*'). */
export function robotsRules(text, agent = UA_TOKEN) {
  const groups = []; let cur = null; let lastWasAgent = false;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(); const value = m[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(value.toLowerCase()); lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!cur) continue;
      if ((key === 'allow' || key === 'disallow') && value) cur.rules.push({ allow: key === 'allow', path: value });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.toLowerCase().includes(a)));
  const pick = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  return pick.flatMap((g) => g.rules);
}

const ruleRe = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`);
/** PURE. May this path(+query) be fetched under these rules? Longest match wins; Allow wins a tie. */
export function robotsAllows(rules, pathAndQuery) {
  let best = null;
  for (const r of rules) {
    if (!ruleRe(r.path).test(pathAndQuery)) continue;
    const len = r.path.length;
    if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow };
  }
  return best ? best.allow : true;
}

export const ROBOTS_TTL_MS = 24 * 3600_000;
export const ROBOTS_UNKNOWN_TTL_MS = 3600_000;
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const STATES = new Set(['ok', 'none', 'unknown']);

/** The robots.txt cache on disk: get(host) -> a FRESH entry {fetched_at, state, body} or null; set(host, state, body). */
export function makeRobotsCache(env = process.env, { now = () => Date.now() } = {}) {
  const dir = env.CREW_ROBOTS_CACHE_DIR ?? path.join(env.CREW_HOME ?? path.join(homedir(), 'crew'), 'cache', 'robots');
  const file = (host) => (HOST_RE.test(String(host)) ? path.join(dir, host) : null); // a host is a file name, never a path
  return {
    dir,
    get(host) {
      const f = file(host); if (!f) return null;
      let e; try { e = JSON.parse(readFileSync(f, 'utf8')); } catch { return null; }
      const at = Date.parse(e?.fetched_at);
      if (!Number.isFinite(at) || !STATES.has(e?.state)) return null;
      const age = now() - at;
      if (age < 0 || age >= (e.state === 'unknown' ? ROBOTS_UNKNOWN_TTL_MS : ROBOTS_TTL_MS)) return null;
      return { fetched_at: e.fetched_at, state: e.state, body: e.state === 'ok' ? String(e.body ?? '') : '' };
    },
    set(host, state, body = '') {
      const f = file(host); if (!f || !STATES.has(state)) return;
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${f}.tmp`, JSON.stringify({ host, fetched_at: new Date(now()).toISOString(), state, body: state === 'ok' ? body : '' }));
      renameSync(`${f}.tmp`, f);
    },
  };
}

/** PURE. A cached state -> rules (ok: parsed body; none: no rules = all allowed) or null (unknown: disallowed). */
export const rulesOfState = (state, body) => (state === 'ok' ? robotsRules(body) : state === 'none' ? [] : null);

// ---------------------------------------------------------------------------------------------------
// The run: one budget object carries the caps, the counters and the log.
// ---------------------------------------------------------------------------------------------------
export function makeLogger(env = process.env, { now = () => new Date() } = {}) {
  const dir = env.CREW_LOG_DIR ?? path.join(env.CREW_HOME ?? path.join(homedir(), 'crew'), 'logs');
  const file = path.join(dir, 'cfp-status.log');
  let ready = false;
  return (event) => {
    if (!ready) { mkdirSync(dir, { recursive: true }); ready = true; }
    appendFileSync(file, `${JSON.stringify({ at: now().toISOString(), ...event })}\n`);
  };
}

export function makeRun({ caps = DEFAULT_CAPS, hosts, fetchImpl = fetch, log = () => {}, clock = () => Date.now(), robotsCache = null }) {
  const startedAt = clock();
  const run = { caps, hosts, fetchImpl, log, clock, startedAt, robotsCache, fetches: 0, pageFetches: 0, robotsHits: 0,
    fetched: 0, refused: 0, failed: 0, capped: 0, robots: new Map(), stopped: null };
  run.left = () => caps.run_ms - (clock() - startedAt);
  run.cap = (what, url) => { run.capped++; if (!run.stopped && what.startsWith('cap_run')) run.stopped = what; log({ event: 'cap', cap: what, url }); };
  return run;
}

/** One request with the per-page and per-run limits. Not a guard by itself: callers check refusal first. */
async function request(run, url, { page = false } = {}) {
  if (run.stopped) return { ok: false, kind: 'capped', reason: run.stopped };
  if (run.fetches >= run.caps.run_fetches) { run.cap('cap_run_fetches', url); return { ok: false, kind: 'capped', reason: 'cap_run_fetches' }; }
  const left = run.left();
  if (left <= 0) { run.cap('cap_run_ms', url); return { ok: false, kind: 'capped', reason: 'cap_run_ms' }; }
  run.fetches++;
  if (page) run.pageFetches++;
  const timeout = Math.min(run.caps.page_timeout_ms, left);
  const runShort = timeout < run.caps.page_timeout_ms;
  try {
    const res = await run.fetchImpl(url, {
      method: 'GET', redirect: 'manual', credentials: 'omit',
      headers: { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.9' },
      signal: AbortSignal.timeout(timeout),
    });
    return { ok: true, res, timeout, runShort };
  } catch (e) {
    const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    if (timedOut && runShort) { run.cap('cap_run_ms', url); return { ok: false, kind: 'capped', reason: 'cap_run_ms' }; }
    return { ok: false, kind: 'failed', reason: timedOut ? 'timeout' : 'unreachable' };
  }
}

const drop = (body) => Promise.resolve().then(() => body?.cancel?.()).then(() => true, () => false);

async function readCapped(run, res, url) {
  const max = run.caps.page_bytes;
  if (!res.body?.getReader) return String(await res.text()).slice(0, max);
  const reader = res.body.getReader(); const dec = new TextDecoder(); let n = 0; let s = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength; s += dec.decode(value, { stream: true });
    if (n >= max) { run.cap('cap_page_bytes', url); await drop(reader); break; } // the rest is never read
  }
  return (s + dec.decode()).slice(0, max);
}

/** Follow a URL through on-list redirects. -> { ok, url, res } | { ok: false, url, kind, reason }. */
async function follow(run, url) {
  let at = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const why = refusal(at, run.hosts);
    if (why) return { ok: false, url: at, kind: 'refused', reason: hop === 0 ? why : `redirect_${why}` };
    const r = await request(run, at);
    if (!r.ok) return { ...r, url: at };
    const { res } = r;
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.('location');
      await drop(res.body);
      if (!loc) return { ok: false, url: at, kind: 'failed', reason: `http_${res.status}_no_location` };
      run.log({ event: 'redirect', url: at, to: new URL(loc, at).toString() });
      at = new URL(loc, at).toString();
      continue;
    }
    return { ok: true, url: at, res };
  }
  return { ok: false, url: at, kind: 'refused', reason: 'too_many_redirects' };
}

/** robots.txt for a host: once per run, from the cache when fresh. -> rules | null (null = the host is disallowed). */
async function robotsFor(run, host) {
  if (run.robots.has(host)) return run.robots.get(host);
  const url = `https://${host}/robots.txt`;
  const hit = run.robotsCache?.get(host) ?? null;
  if (hit) {
    const rules = rulesOfState(hit.state, hit.body);
    run.robotsHits++;
    run.log({ event: 'robots', host, url, cache: 'hit', state: hit.state, cached_at: hit.fetched_at, allowed_rules: rules ? rules.length : null });
    run.robots.set(host, rules);
    return rules;
  }
  const r = await follow(run, url);
  let state = 'unknown'; let body = '';
  if (r.ok && r.res.status === 404) { await drop(r.res.body); state = 'none'; }
  else if (r.ok && r.res.ok) {
    try { body = await readCapped(run, r.res, url); state = 'ok'; } catch { state = 'unknown'; }
  } else if (r.ok) { await drop(r.res.body); }
  const rules = rulesOfState(state, body);
  run.log({ event: 'robots', host, url, cache: run.robotsCache ? 'miss' : 'off', status: r.ok ? r.res.status : r.reason, state, allowed_rules: rules ? rules.length : null });
  if (r.ok || r.kind !== 'capped') { // a capped run decides nothing about the host, and caches nothing
    run.robots.set(host, rules);
    try { run.robotsCache?.set(host, state, body); } catch (e) { run.log({ event: 'robots_cache_error', host, error: String(e?.message ?? e) }); }
  }
  return rules;
}

/**
 * The guarded page read. -> { ok: true, url, text } | { ok: false, url, kind: refused|failed|capped, reason }.
 * Every hop is on the list AND allowed by its host's robots.txt.
 */
export async function guardedFetch(run, url) {
  let at = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const why = refusal(at, run.hosts);
    if (why) return done(run, { ok: false, url: at, kind: 'refused', reason: hop === 0 ? why : `redirect_${why}` });
    const u = new URL(at);
    const rules = await robotsFor(run, u.hostname.toLowerCase());
    if (rules === null) return done(run, { ok: false, url: at, kind: run.stopped ? 'capped' : 'refused', reason: run.stopped ?? 'robots_unavailable' });
    if (!robotsAllows(rules, u.pathname + u.search)) return done(run, { ok: false, url: at, kind: 'refused', reason: 'robots_disallow' });
    const r = await request(run, at, { page: true });
    if (!r.ok) return done(run, { ...r, url: at });
    const { res } = r;
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.('location');
      await drop(res.body);
      if (!loc) return done(run, { ok: false, url: at, kind: 'failed', reason: `http_${res.status}_no_location` });
      const to = new URL(loc, at).toString();
      run.log({ event: 'redirect', url: at, to });
      at = to;
      continue;
    }
    if (!res.ok) { await drop(res.body); return done(run, { ok: false, url: at, kind: 'failed', reason: `http_${res.status}` }); }
    const type = String(res.headers?.get?.('content-type') ?? 'text/html');
    if (!/^text\//i.test(type) && !/xhtml|xml/i.test(type)) { await drop(res.body); return done(run, { ok: false, url: at, kind: 'failed', reason: 'not_text' }); }
    try {
      const text = await readCapped(run, res, at);
      return done(run, { ok: true, url: at, text });
    } catch (e) {
      const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      return done(run, { ok: false, url: at, kind: timedOut && r.runShort ? 'capped' : 'failed', reason: timedOut ? (r.runShort ? 'cap_run_ms' : 'timeout') : 'read_error' });
    }
  }
  return done(run, { ok: false, url: at, kind: 'refused', reason: 'too_many_redirects' });
}

function done(run, r) {
  if (r.ok) { run.fetched++; run.log({ event: 'fetch', url: r.url, bytes: r.text.length }); }
  else if (r.kind === 'refused') { run.refused++; run.log({ event: 'refused', url: r.url, reason: r.reason }); }
  else if (r.kind === 'failed') { run.failed++; run.log({ event: 'failed', url: r.url, reason: r.reason }); }
  // capped: logged by run.cap where it happened
  return r;
}

// ---------------------------------------------------------------------------------------------------
// Text.
// ---------------------------------------------------------------------------------------------------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—' };
/** PURE. HTML -> plain text, scripts and styles dropped. */
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|td|section|article)>/gi, '. ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m))
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/([.!?])(\s*\.)+/g, '$1')
    .trim();
}

export const AVAILABILITY = /\b(ruled out|out for (the|this|saturday|friday|the game|the season|the playoffs?|the bowl)|(is|are|was|will be|listed as|remains?) out\b|doubtful|questionable|opt(ed|s|ing)? out|opt-out|will not play|won['’]t play|not expected to play|did not travel|season-ending|returns? (from|to)|returning from|cleared to (play|return)|game-time decision|day-to-day)\b/i;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** PURE. Who an excerpt can be about: [{team, re}] from club names and player names (4+ chars). */
export function matchers(clubs) {
  return clubs.map((c) => {
    const names = [c.name, c.school, ...(c.players ?? [])].filter((n) => n && String(n).length >= 4);
    return { team: c.name ?? c.abbr, re: names.length ? new RegExp(`\\b(${names.map((n) => esc(String(n))).join('|')})\\b`) : null };
  }).filter((m) => m.re);
}

/** PURE. Page text -> [{team, excerpt}], one per qualifying sentence. */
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

export const CLUBS_SQL = `WITH r AS (${ROUNDS_SQL}),
  pick AS (SELECT * FROM r ORDER BY (which = 'open') DESC LIMIT 1),
  clubs AS (SELECT (c->>'teamId')::int AS team_id, c->>'abbr' AS abbr, c->>'name' AS name
              FROM pick CROSS JOIN LATERAL jsonb_array_elements(COALESCE(pick.board, '[]'::jsonb)) AS c)
SELECT clubs.team_id, clubs.abbr, COALESCE(clubs.name, t.name) AS name, t.name AS school,
       COALESCE((SELECT jsonb_agg(p.full_name) FROM players p
                  WHERE p.current_team_id = clubs.team_id AND p.position IN ('QB', 'RB', 'WR', 'TE')), '[]'::jsonb) AS players
  FROM clubs LEFT JOIN teams t ON t.id = clubs.team_id`;

// MISSED GAMES (player-card-fix, 2 Dec 2026; capped and ranked per the CrewOS ops review of #129). A player on a
// club in scope who missed his team's last completed game, or 2+ of its last 5, is a CANDIDATE for a status check -
// the player card's amber-line rule (./footballAvailability.mjs availabilityOf; the app imports that same file).
// A player who has played NO game this season is not a candidate (PROD round 262: 499 such roster-depth names of 778).
// A "game" is a completed team game this season with box rows; he PLAYED it when his line there has any offence.
// The source per game is the card's (lib/run/lines.js cfbSourceFor): CFBD rows when the game has them, else BDL's
// live lines. This SQL mirrors lib/run/footballLast5.js selectSeason (crew/ cannot import the app).
//
// CAP AND RANK. At most MISSED_CAP (20) are checked per run, ranked by season PPR average (per game PLAYED, the
// card's scoring: ./cfpStatus.mjs pprPoints, pinned to lib/run/football.js footballLineScore by the test) desc, then
// the current miss streak desc, then the most recent miss (newest first), then player_id. SCOPE: a window run takes
// the open (else next) round's clubs - the `missed:` line; a prelock run takes its match's two clubs - its entry in
// the `missed_by_match:` line (cfp-status takes no arguments, so both are printed and the Watcher picks by trigger).
// PROD round 262 on 2 Dec: 279 candidates (20 checked, 259 skipped); Malachi Toney (MIA, 8 of 12, last played Oct 31) is the case this is for.
export const MISSED_CAP = 20;
export const MISSED_NEXT = 5;   // names of the next skipped, for the deliverable summary

const STAT_COLS = ['pass_att', 'pass_yds', 'pass_td', 'pass_int', 'rush_car', 'rush_yds', 'rush_td', 'rec', 'rec_yds', 'rec_td', 'fum_lost'];
export const MISSED_SQL = `WITH r AS (${ROUNDS_SQL}),
  pick AS (SELECT * FROM r ORDER BY (which = 'open') DESC LIMIT 1),
  clubs AS (SELECT DISTINCT (c->>'teamId')::int AS team_id, c->>'abbr' AS abbr
              FROM pick CROSS JOIN LATERAL jsonb_array_elements(COALESCE(pick.board, '[]'::jsonb)) AS c),
  season AS (SELECT max(m.season_year) AS y FROM pick
               CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(pick.match_ids, '[]'::jsonb)) AS mid
               JOIN matches m ON m.id = mid::int),
  games AS (SELECT clubs.team_id, clubs.abbr, m.id, m.kickoff_at,
                   EXISTS (SELECT 1 FROM cfb_player_game_stats s WHERE s.match_id = m.id) AS has_cfbd,
                   EXISTS (SELECT 1 FROM cfb_live_player_lines l WHERE l.match_id = m.id) AS has_live
              FROM clubs JOIN matches m ON m.home_team_id = clubs.team_id OR m.away_team_id = clubs.team_id
              JOIN leagues lg ON lg.id = m.league_id AND lg.slug = 'cfb'
             WHERE m.status = 'final' AND m.season_year = (SELECT y FROM season)),
  g AS (SELECT * FROM games WHERE has_cfbd OR has_live),
  p AS (SELECT p.id, p.full_name, p.position, p.current_team_id AS team_id, p.external_ids->>'bdl_ncaaf' AS bdl
          FROM players p JOIN clubs ON clubs.team_id = p.current_team_id
         WHERE p.position IN ('QB', 'RB', 'WR', 'TE'))
SELECT p.id AS player_id, p.full_name, p.position, g.team_id, g.abbr, g.id AS match_id, g.kickoff_at,
       ${STAT_COLS.map((c) => `x.${c}`).join(', ')}
  FROM p JOIN g ON g.team_id = p.team_id
  LEFT JOIN LATERAL (
    SELECT ${STAT_COLS.map((c) => `s.${c}`).join(', ')}
      FROM cfb_player_game_stats s WHERE g.has_cfbd AND s.match_id = g.id AND s.player_id = p.id
    UNION ALL
    SELECT ${STAT_COLS.map((c) => (c === 'fum_lost' ? 'NULL::int' : `l.${c}`)).join(', ')}
      FROM cfb_live_player_lines l WHERE NOT g.has_cfbd AND l.match_id = g.id AND p.bdl IS NOT NULL AND l.bdl_player_id::text = p.bdl
    LIMIT 1) x ON true
 ORDER BY p.id, g.kickoff_at DESC, g.id DESC`;

const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
/** PURE. Did this box line have any offence (lib/run/footballLast5.js hasOffense)? */
export const hasOffence = (r) => Boolean(r) && (num(r.pass_att) > 0 || num(r.pass_yds) !== 0 || num(r.rush_car) > 0
  || num(r.rush_yds) !== 0 || num(r.rec) > 0 || num(r.rec_yds) !== 0 || num(r.fum_lost) > 0);
/** PURE. PPR points for one CFB line, the round's scoring (lib/fantasy/scoring.js SCORING, PPR), one decimal. */
export function pprPoints(r = {}) {
  const pts = num(r.pass_yds) / 25 + num(r.pass_td) * 4 - num(r.pass_int) * 2
    + num(r.rush_yds) / 10 + num(r.rush_td) * 6
    + num(r.rec_yds) / 10 + num(r.rec_td) * 6 + num(r.rec) * 1
    - num(r.fum_lost) * 2;
  return Math.round(pts * 10) / 10;
}

/**
 * PURE. MISSED_SQL rows (one per player per team game) -> every CANDIDATE, ranked:
 * [{ team, team_id, player, player_id, position, played, of, streak, missed_of_last5, last_played, last_missed, ppr_avg }]
 * (dates 'YYYY-MM-DD' UTC or null; ppr_avg per game played, one decimal, 0 when he played none).
 */
export function missedFrom(rows = []) {
  const by = new Map();
  for (const r of rows) {
    const k = String(r.player_id);
    if (!by.has(k)) by.set(k, { r, games: [] });
    const played = hasOffence(r);
    by.get(k).games.push({ kickoffAt: r.kickoff_at ? new Date(r.kickoff_at).toISOString() : null, dnp: !played, pts: played ? pprPoints(r) : null });
  }
  const out = [];
  for (const { r, games } of by.values()) {
    games.sort((a, b) => String(b.kickoffAt).localeCompare(String(a.kickoffAt)));
    const av = availabilityOf(games);
    if (!av.warn || av.neverPlayed) continue;   // played no game this season: roster depth, not an availability change
    const pts = games.filter((x) => !x.dnp).map((x) => x.pts);
    const lastMissed = games.find((x) => x.dnp)?.kickoffAt ?? null;
    out.push({ team: r.abbr, team_id: Number(r.team_id), player: r.full_name, player_id: Number(r.player_id), position: r.position,
      played: av.played, of: av.total, streak: av.streak, missed_of_last5: av.missedOfLast5,
      last_played: av.lastPlayedAt ? av.lastPlayedAt.slice(0, 10) : null,
      last_missed: lastMissed ? lastMissed.slice(0, 10) : null,
      ppr_avg: pts.length ? Math.round((pts.reduce((a, b) => a + b, 0) / pts.length) * 10) / 10 : 0 });
  }
  return out.sort((a, b) => b.ppr_avg - a.ppr_avg || b.streak - a.streak
    || String(b.last_missed ?? '').localeCompare(String(a.last_missed ?? '')) || a.player_id - b.player_id);
}

/** PURE. Ranked candidates -> what one run checks: { candidates: N, checked: [<= cap], skipped: N - checked, next_skipped: [names] }. */
export function capMissed(ranked = [], cap = MISSED_CAP) {
  const checked = ranked.slice(0, cap);
  return { candidates: ranked.length, checked, skipped: ranked.length - checked.length,
    next_skipped: ranked.slice(cap, cap + MISSED_NEXT).map((m) => `${m.player} (${m.team})`) };
}

/** PURE. Per match of the round: its two clubs' candidates, capped -> { [match_id]: { teams, ...capMissed } }. */
export function missedByMatch(ranked = [], matches = []) {
  const out = {};
  for (const m of matches) {
    const ids = new Set([m.home_team_id, m.away_team_id].filter((x) => x != null).map(Number));
    out[String(m.match_id)] = { teams: [m.home, m.away], ...capMissed(ranked.filter((c) => ids.has(c.team_id))) };
  }
  return out;
}

/** PURE. Which listed urls to read this run: team pages only for alive clubs; team-less pages always. */
export function urlsFor(urls, clubs) {
  if (!clubs.length) return [];
  const alive = new Set(clubs.flatMap((c) => [c.name, c.school, c.abbr]).filter(Boolean).map((s) => String(s).toLowerCase()));
  return urls.filter((u) => u.team == null || alive.has(String(u.team).toLowerCase()));
}

/** The run, everything outside injected. Sequential: one request at a time, in list order. */
export async function collect({ clubs, allow, fetchImpl = fetch, log = () => {}, clock = () => Date.now(), now = () => new Date(), robotsCache = null }) {
  const run = makeRun({ caps: allow.caps, hosts: allow.hosts, fetchImpl, log, clock, robotsCache });
  for (const r of allow.refused) { run.refused++; log({ event: 'refused', url: r.url, reason: `allowlist_${r.reason}` }); }
  const items = [];
  const who = matchers(clubs);
  const todo = urlsFor(allow.urls, clubs);
  for (const entry of todo) {
    if (run.stopped) { run.cap(run.stopped, entry.url); continue; }
    const r = await guardedFetch(run, entry.url);
    if (!r.ok) continue;
    const scope = entry.team == null ? who : who.filter((w) => String(w.team).toLowerCase() === String(entry.team).toLowerCase());
    const at = now().toISOString();
    for (const e of excerptsFrom(htmlToText(r.text), scope)) items.push({ team: e.team, url: r.url, fetched_at: at, excerpt: e.excerpt });
  }
  const hosts = new Set(todo.map((u) => new URL(u.url).hostname.toLowerCase()));
  return { items, urls: todo.length, hosts: hosts.size, run };
}

/** PURE. The SUMMARY fields, in their printed order; the two added 7 Dec go LAST so the old fields keep their place. */
export const summaryOf = ({ teams, res, excerpts, missed }) => ({
  status: 'ok', teams, urls: res.urls, fetched: res.run.fetched, refused: res.run.refused, failed: res.run.failed,
  capped: res.run.capped, excerpts, missed: missed.candidates, missed_checked: missed.checked.length,
  hosts_checked: `${res.run.robots.size}/${res.hosts}`, pages_fetched: res.run.pageFetches,
});

export async function main({ argv, env }) {
  parseArgs(argv, []);
  const url = requireReaderUrl(env);
  const allow = readAllowlist(env);
  const rows = await query(url, CLUBS_SQL);
  const clubs = rows.map((r) => ({ abbr: r.abbr, name: r.name, school: r.school, players: Array.isArray(r.players) ? r.players : [] }));
  const res = await collect({ clubs, allow, log: makeLogger(env), robotsCache: makeRobotsCache(env) });
  const { items } = res;
  const ranked = clubs.length ? missedFrom(await query(url, MISSED_SQL)) : [];
  const roundMatches = clubs.length ? await query(url, MATCHES_SQL) : [];
  const which = roundMatches.some((m) => m.which === 'open') ? 'open' : 'next';   // the round CLUBS_SQL picked
  const missed = capMissed(ranked);
  const byMatch = missedByMatch(ranked, roundMatches.filter((m) => m.which === which));
  return {
    lines: [JSON.stringify(items), `missed: ${JSON.stringify(missed)}`, `missed_by_match: ${JSON.stringify(byMatch)}`],
    summary: summaryOf({ teams: clubs.length, res, excerpts: items.length, missed }),
    code: 0,
  };
}
