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
//   - robots.txt is fetched once per host (the robots fetch counts toward the run cap) and honoured for
//     user-agent `sportsvyn-crew-cfp-status` (else `*`), longest match wins, Allow beats Disallow on a
//     tie. 404 = no robots = allowed; any other failure (5xx, timeout, refused) = that host disallowed.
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
// questionable, opted out, will not play, returns ...), each with the exact URL read. Then
//   SUMMARY cfp-status status=ok teams=<n> urls=<n> fetched=<n> refused=<n> failed=<n> capped=<n> excerpts=<n>
// No open/next CFP round = `[]`, teams=0, nothing fetched. A page that fails is logged, not exit 2 (a news
// site down is not a crew SETUP ticket); a missing or bad allow-list file IS exit 2. Read only: one SELECT
// through crew_reader; nothing written but the log line.
import { readFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseArgs, requireReaderUrl, SetupError } from './common.mjs';
import { query } from './db.mjs';
import { ROUNDS_SQL } from './cfpRound.mjs';
import { availabilityOf } from '../../lib/run/footballAvailability.js';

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

export function makeRun({ caps = DEFAULT_CAPS, hosts, fetchImpl = fetch, log = () => {}, clock = () => Date.now() }) {
  const startedAt = clock();
  const run = { caps, hosts, fetchImpl, log, clock, startedAt, fetches: 0, fetched: 0, refused: 0, failed: 0, capped: 0, robots: new Map(), stopped: null };
  run.left = () => caps.run_ms - (clock() - startedAt);
  run.cap = (what, url) => { run.capped++; if (!run.stopped && what.startsWith('cap_run')) run.stopped = what; log({ event: 'cap', cap: what, url }); };
  return run;
}

/** One request with the per-page and per-run limits. Not a guard by itself: callers check refusal first. */
async function request(run, url) {
  if (run.stopped) return { ok: false, kind: 'capped', reason: run.stopped };
  if (run.fetches >= run.caps.run_fetches) { run.cap('cap_run_fetches', url); return { ok: false, kind: 'capped', reason: 'cap_run_fetches' }; }
  const left = run.left();
  if (left <= 0) { run.cap('cap_run_ms', url); return { ok: false, kind: 'capped', reason: 'cap_run_ms' }; }
  run.fetches++;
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

/** robots.txt for a host, once per run. -> rules | null (null = the host is disallowed). */
async function robotsFor(run, host) {
  if (run.robots.has(host)) return run.robots.get(host);
  const url = `https://${host}/robots.txt`;
  const r = await follow(run, url);
  let rules = null;
  if (r.ok && r.res.status === 404) { await drop(r.res.body); rules = []; }
  else if (r.ok && r.res.ok) { rules = robotsRules(await readCapped(run, r.res, url)); }
  else if (r.ok) { await drop(r.res.body); }
  run.log({ event: 'robots', host, url, status: r.ok ? r.res.status : r.reason, allowed_rules: rules ? rules.length : null });
  if (r.ok || r.kind !== 'capped') run.robots.set(host, rules); // a capped run decides nothing about the host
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
    const r = await request(run, at);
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

// MISSED GAMES (player-card-fix, 2 Dec 2026). The players on the round's clubs who missed their team's last
// completed game, or 2+ of its last 5, are listed for a status check - the same rule the player card's amber
// line uses (lib/run/footballAvailability.js availabilityOf, imported: it is pure). A "game" is a completed
// team game this season that has box rows; he PLAYED it when his line there has any offence. The source per
// game is the card's (lib/run/lines.js cfbSourceFor): CFBD rows when the game has them, else BDL's live lines.
// This SQL mirrors lib/run/footballLast5.js selectSeason (which cannot be imported: it reaches lib/db.js).
// Only REGULARS are listed - he played at least half his team's games (8 of 12 yes, 1 of 12 no): the card warns
// for anyone, but a depth WR with one catch is not a status question (PROD round of 20 clubs, 2 Dec: 279 warn
// cases, 90 regulars). Malachi Toney (MIA, 8 of 12, last played Oct 31) is the case this exists for.
const OFFENCE_CFBD = `(COALESCE(s.pass_att,0) > 0 OR COALESCE(s.pass_yds,0) <> 0 OR COALESCE(s.rush_car,0) > 0
  OR COALESCE(s.rush_yds,0) <> 0 OR COALESCE(s.rec,0) > 0 OR COALESCE(s.rec_yds,0) <> 0 OR COALESCE(s.fum_lost,0) > 0)`;
const OFFENCE_LIVE = `(COALESCE(l.pass_att,0) > 0 OR COALESCE(l.pass_yds,0) <> 0 OR COALESCE(l.rush_car,0) > 0
  OR COALESCE(l.rush_yds,0) <> 0 OR COALESCE(l.rec,0) > 0 OR COALESCE(l.rec_yds,0) <> 0)`;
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
SELECT p.id AS player_id, p.full_name, p.position, g.abbr, g.id AS match_id, g.kickoff_at,
       CASE WHEN g.has_cfbd
            THEN EXISTS (SELECT 1 FROM cfb_player_game_stats s WHERE s.match_id = g.id AND s.player_id = p.id AND ${OFFENCE_CFBD})
            ELSE EXISTS (SELECT 1 FROM cfb_live_player_lines l WHERE l.match_id = g.id AND p.bdl IS NOT NULL
                          AND l.bdl_player_id::text = p.bdl AND ${OFFENCE_LIVE}) END AS played
  FROM p JOIN g ON g.team_id = p.team_id
 ORDER BY p.id, g.kickoff_at DESC, g.id DESC`;

/**
 * PURE. MISSED_SQL rows (one per player per team game, newest first within a player) -> the players to check:
 * [{ team, player, player_id, position, played, of, streak, missed_of_last5, last_played }] (last_played
 * 'YYYY-MM-DD' UTC, or null). Only availabilityOf's warn cases, and only regulars (played >= half the team games).
 */
export function missedFrom(rows = []) {
  const by = new Map();
  for (const r of rows) {
    const k = String(r.player_id);
    if (!by.has(k)) by.set(k, { r, games: [] });
    by.get(k).games.push({ kickoffAt: r.kickoff_at ? new Date(r.kickoff_at).toISOString() : null, dnp: r.played !== true });
  }
  const out = [];
  for (const { r, games } of by.values()) {
    games.sort((a, b) => String(b.kickoffAt).localeCompare(String(a.kickoffAt)));
    const av = availabilityOf(games);
    if (!av.warn || av.played * 2 < av.total) continue;   // regulars only (see above)
    out.push({ team: r.abbr, player: r.full_name, player_id: Number(r.player_id), position: r.position,
      played: av.played, of: av.total, streak: av.streak, missed_of_last5: av.missedOfLast5,
      last_played: av.lastPlayedAt ? av.lastPlayedAt.slice(0, 10) : null });
  }
  return out.sort((a, b) => String(a.team).localeCompare(String(b.team)) || b.streak - a.streak || a.player_id - b.player_id);
}

/** PURE. Which listed urls to read this run: team pages only for alive clubs; team-less pages always. */
export function urlsFor(urls, clubs) {
  if (!clubs.length) return [];
  const alive = new Set(clubs.flatMap((c) => [c.name, c.school, c.abbr]).filter(Boolean).map((s) => String(s).toLowerCase()));
  return urls.filter((u) => u.team == null || alive.has(String(u.team).toLowerCase()));
}

/** The run, everything outside injected. Sequential: one request at a time, in list order. */
export async function collect({ clubs, allow, fetchImpl = fetch, log = () => {}, clock = () => Date.now(), now = () => new Date() }) {
  const run = makeRun({ caps: allow.caps, hosts: allow.hosts, fetchImpl, log, clock });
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
  return { items, urls: todo.length, run };
}

export async function main({ argv, env }) {
  parseArgs(argv, []);
  const url = requireReaderUrl(env);
  const allow = readAllowlist(env);
  const rows = await query(url, CLUBS_SQL);
  const clubs = rows.map((r) => ({ abbr: r.abbr, name: r.name, school: r.school, players: Array.isArray(r.players) ? r.players : [] }));
  const { items, urls, run } = await collect({ clubs, allow, log: makeLogger(env) });
  const missed = clubs.length ? missedFrom(await query(url, MISSED_SQL)) : [];
  return {
    lines: [JSON.stringify(items), `missed: ${JSON.stringify(missed)}`],
    summary: { status: 'ok', teams: clubs.length, urls, fetched: run.fetched, refused: run.refused, failed: run.failed, capped: run.capped, excerpts: items.length, missed: missed.length },
    code: 0,
  };
}
