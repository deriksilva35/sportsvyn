// crew/lib/cfpStatus.test.mjs - cfp-status (watcher-1.5.11 v3), network stubbed: allow-list hit + miss,
// off-list redirect, espn refused, robots disallow, size cap, time cap, run cap, no cookies, output shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  loadAllowlist, readAllowlist, refusal, guardedFetch, makeRun, collect, robotsRules, robotsAllows,
  excerptsFrom, matchers, htmlToText, isEspn, urlsFor, makeLogger, DEFAULT_CAPS,
  makeRobotsCache, summaryOf, ROBOTS_TTL_MS, ROBOTS_UNKNOWN_TTL_MS,
} from './cfpStatus.mjs';

const html = (body) => ({ status: 200, body, type: 'text/html; charset=utf-8' });
/** A stub fetch: routes[url] = {status, body, type, location} | (init) => that. robots.txt 404 unless routed. */
function stub(routes = {}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    let r = routes[url];
    if (typeof r === 'function') r = await r(init);
    if (!r) r = { status: 404, body: 'not found', type: 'text/plain' };
    const headers = { 'content-type': r.type ?? 'text/html' };
    if (r.location) headers.location = r.location;
    return new Response(r.status >= 300 && r.status < 400 ? null : r.body, { status: r.status, headers });
  };
  return { impl, calls, pages: () => calls.filter((c) => !c.url.endsWith('/robots.txt')).map((c) => c.url) };
}
const ALLOW = (urls, caps) => loadAllowlist({ urls, caps });
const runFor = (allow, s, extra = {}) => makeRun({ caps: allow.caps, hosts: allow.hosts, fetchImpl: s.impl, ...extra });
const A = 'https://www.secsports.com/reports/football';

test('allow-list hit: a listed https URL is fetched (robots.txt first) and read as text', async () => {
  const allow = ALLOW([{ team: null, url: A }]);
  const s = stub({ [A]: html('<p>ok</p>') });
  const r = await guardedFetch(runFor(allow, s), A);
  assert.deepEqual([r.ok, r.url, r.text], [true, A, '<p>ok</p>']);
  assert.deepEqual(s.calls.map((c) => c.url), ['https://www.secsports.com/robots.txt', A]);
});

test('allow-list miss: an unlisted host, http, a port or credentials is refused before any request', async () => {
  const allow = ALLOW([{ team: null, url: A }]);
  for (const [url, why] of [
    ['https://evil.example/reports', 'off_list'], ['http://www.secsports.com/reports/football', 'not_https'],
    ['https://secsports.com/reports/football', 'off_list'], ['https://www.secsports.com:8443/x', 'off_list'],
    ['https://u:p@www.secsports.com/x', 'off_list'], ['not a url', 'bad_url'],
  ]) {
    const s = stub();
    const r = await guardedFetch(runFor(allow, s), url);
    assert.deepEqual([r.ok, r.kind, r.reason], [false, 'refused', why], url);
    assert.equal(s.calls.length, 0, `${url} made a request`);
  }
  assert.equal(refusal(A, allow.hosts), null);
});

test('a redirect off the list is refused and never followed; one to a listed host is followed', async () => {
  const allow = ALLOW([{ team: null, url: A }]);
  const off = stub({ [A]: { status: 302, location: 'https://tracker.example/x' } });
  const r = await guardedFetch(runFor(allow, off), A);
  assert.deepEqual([r.ok, r.kind, r.reason, r.url], [false, 'refused', 'redirect_off_list', 'https://tracker.example/x']);
  assert.ok(!off.calls.some((c) => c.url.includes('tracker.example')));
  assert.equal(off.calls.at(-1).init.redirect, 'manual', 'fetch never follows a redirect itself');

  const on = stub({ [A]: { status: 301, location: '/reports/football/2026' }, 'https://www.secsports.com/reports/football/2026': html('<p>moved</p>') });
  const ok = await guardedFetch(runFor(allow, on), A);
  assert.deepEqual([ok.ok, ok.url], [true, 'https://www.secsports.com/reports/football/2026']);
});

test('espn.com and every subdomain are refused, even when listed and even as a redirect target', async () => {
  const allow = ALLOW([{ team: null, url: 'https://www.espn.com/college-football/injuries' }, { team: null, url: 'https://espn.com/x' }, { team: null, url: 'https://a.b.espn.com/y' }, { team: null, url: A }]);
  assert.deepEqual(allow.urls.map((u) => u.url), [A]);
  assert.deepEqual(allow.refused.map((r) => r.reason), ['espn', 'espn', 'espn']);
  // forced onto the host list anyway: still refused at request time
  const forced = { caps: DEFAULT_CAPS, hosts: new Set(['www.espn.com', 'www.secsports.com']) };
  const s = stub({ [A]: { status: 302, location: 'https://www.espn.com/college-football/' } });
  assert.equal((await guardedFetch(runFor(forced, s), 'https://www.espn.com/college-football/injuries')).reason, 'espn');
  assert.equal((await guardedFetch(runFor(forced, s), A)).reason, 'redirect_espn');
  assert.ok(!s.calls.some((c) => /espn/.test(c.url)), 'no request ever reached espn');
  for (const h of ['espn.com', 'www.espn.com', 'x.y.espn.com', 'ESPN.COM', 'espncdn.com', 'espn.co.uk']) assert.ok(isEspn(h), h);
  for (const h of ['secsports.com', 'notespn.com', 'espnfan.example']) assert.ok(!isEspn(h), h);
});

test('robots.txt is fetched once per host and honoured; an unreadable robots.txt disallows the host', async () => {
  const allow = ALLOW([{ team: null, url: A }, { team: null, url: 'https://www.secsports.com/news/football' }, { team: null, url: 'https://down.example/news' }]);
  const s = stub({
    'https://www.secsports.com/robots.txt': { status: 200, type: 'text/plain', body: 'User-agent: *\nDisallow: /reports/\nAllow: /reports/public\n\nUser-agent: otherbot\nDisallow: /' },
    'https://www.secsports.com/news/football': html('<p>news</p>'),
    'https://down.example/robots.txt': { status: 503, body: 'x', type: 'text/plain' },
  });
  const run = runFor(allow, s);
  assert.equal((await guardedFetch(run, A)).reason, 'robots_disallow');
  assert.equal((await guardedFetch(run, 'https://www.secsports.com/news/football')).ok, true);
  assert.equal((await guardedFetch(run, 'https://down.example/news')).reason, 'robots_unavailable');
  assert.equal(s.calls.filter((c) => c.url === 'https://www.secsports.com/robots.txt').length, 1, 'robots.txt read once per host');
  assert.ok(!s.calls.some((c) => c.url === A || c.url === 'https://down.example/news'), 'no disallowed page was requested');
  // the parser: our own group beats '*', longest match wins, Allow wins a tie, $ and * work
  const rules = robotsRules('User-agent: *\nDisallow: /\n\nUser-agent: sportsvyn-crew-cfp-status\nDisallow: /private\nAllow: /private/ok$\nDisallow: /*.pdf');
  assert.equal(robotsAllows(rules, '/news'), true);
  assert.equal(robotsAllows(rules, '/private/x'), false);
  assert.equal(robotsAllows(rules, '/private/ok'), true);
  assert.equal(robotsAllows(rules, '/a/b.pdf'), false);
  assert.equal(robotsAllows(robotsRules(''), '/anything'), true);
});

test('size cap: a page is cut at page_bytes and the cap is logged', async () => {
  const allow = ALLOW([{ team: null, url: A }], { page_bytes: 50_000 });
  const log = [];
  const r = await guardedFetch(runFor(allow, stub({ [A]: html('x'.repeat(300_000)) }), { log: (e) => log.push(e) }), A);
  assert.ok(r.ok && r.text.length === 50_000, String(r.text?.length));
  assert.ok(log.some((e) => e.event === 'cap' && e.cap === 'cap_page_bytes'));
});

test('time caps: a slow page times out at page_timeout_ms; past run_ms nothing more starts', async () => {
  const allow = ALLOW([{ team: null, url: A }], { page_timeout_ms: 50 });
  // never answers; only the AbortSignal ends it (a keep-alive timer stands in for the socket a real
  // fetch holds open: AbortSignal.timeout is unref'd and would otherwise let the loop drain)
  const hang = stub({ [A]: (init) => new Promise((_, rej) => {
    const keep = setTimeout(() => {}, 5_000);
    init.signal.addEventListener('abort', () => { clearTimeout(keep); rej(init.signal.reason); });
  }) });
  const r = await guardedFetch(runFor(allow, hang), A);
  assert.deepEqual([r.ok, r.kind, r.reason], [false, 'failed', 'timeout']);
  // run clock past run_ms: refused as a cap, no request made
  let t = 0;
  const log = [];
  const allow2 = ALLOW([{ team: null, url: A }, { team: null, url: 'https://www.secsports.com/b' }], { run_ms: 1000 });
  const s = stub({ [A]: () => { t = 5000; return html('<p>a</p>'); } });
  const res = await collect({ clubs: [{ name: 'Texas', players: [] }], allow: allow2, fetchImpl: s.impl, log: (e) => log.push(e), clock: () => t });
  assert.deepEqual(s.pages(), [A], 'the second url never started');
  assert.ok(log.some((e) => e.event === 'cap' && e.cap === 'cap_run_ms'));
  assert.ok(res.run.capped >= 1);
});

test('run cap: at most run_fetches requests per run, robots.txt included', async () => {
  const urls = Array.from({ length: 6 }, (_, i) => ({ team: null, url: `https://www.secsports.com/p${i}` }));
  const allow = ALLOW(urls, { run_fetches: 4 });
  const s = stub(Object.fromEntries(urls.map((u) => [u.url, html('<p>x</p>')])));
  const log = [];
  const res = await collect({ clubs: [{ name: 'Texas', players: [] }], allow, fetchImpl: s.impl, log: (e) => log.push(e) });
  assert.equal(s.calls.length, 4, 'robots + 3 pages');
  assert.equal(res.run.fetched, 3);
  assert.ok(log.some((e) => e.event === 'cap' && e.cap === 'cap_run_fetches'));
});

test('no cookies: credentials omitted and no Cookie header on any request', async () => {
  const allow = ALLOW([{ team: null, url: A }]);
  const s = stub({ [A]: html('<p>x</p>') });
  await guardedFetch(runFor(allow, s), A);
  for (const c of s.calls) {
    assert.equal(c.init.credentials, 'omit');
    assert.equal(c.init.method, 'GET');
    assert.ok(!Object.keys(c.init.headers).some((h) => /cookie|authorization/i.test(h)), JSON.stringify(c.init.headers));
  }
});

const CLUBS = [{ abbr: 'TEX', name: 'Texas', school: 'Texas', players: ['Arch Manning', 'Quintrevion Wisner'] }, { abbr: 'UGA', name: 'Georgia', school: 'Georgia', players: [] }];

test('output shape: [{team, url, fetched_at, excerpt}], plain text, only alive clubs; no link is followed', async () => {
  const page = `<html><script>var x = "Texas is out";</script><body>
    <p>Texas quarterback <b>Arch Manning</b> is questionable for Saturday with an ankle injury.</p>
    <p>Georgia won the game easily last week.</p>
    <p>Quintrevion Wisner has opted out of the remainder of the season.</p>
    <p>Alabama's star is out for the season.</p>
    <a href="/news/2026/12/02/texas-availability">Texas availability update</a></body></html>`;
  const allow = ALLOW([{ team: null, url: A }, { team: 'Ohio State', url: 'https://www.secsports.com/osu' }]);
  const s = stub({ [A]: html(page) });
  const res = await collect({ clubs: CLUBS, allow, fetchImpl: s.impl, now: () => new Date('2026-12-07T17:00:00Z') });
  assert.deepEqual(res.items, [
    { team: 'Texas', url: A, fetched_at: '2026-12-07T17:00:00.000Z', excerpt: 'Texas quarterback Arch Manning is questionable for Saturday with an ankle injury.' },
    { team: 'Texas', url: A, fetched_at: '2026-12-07T17:00:00.000Z', excerpt: 'Quintrevion Wisner has opted out of the remainder of the season.' },
  ]);
  assert.ok(res.items.every((i) => !/[<>]/.test(i.excerpt)), 'no HTML');
  assert.deepEqual(s.pages(), [A], 'no link followed, and a page for a club not alive is not fetched');
  assert.deepEqual(urlsFor(allow.urls, []), [], 'no alive club = nothing to fetch');
});

test('the log: every fetch, refusal and cap is one JSON line in $CREW_LOG_DIR/cfp-status.log', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cfp-log-'));
  try {
    const log = makeLogger({ CREW_LOG_DIR: dir }, { now: () => new Date('2026-12-07T17:00:00Z') });
    const allow = ALLOW([{ team: null, url: A }, { team: null, url: 'https://www.espn.com/x' }], { run_fetches: 2 });
    await collect({ clubs: CLUBS, allow, fetchImpl: stub({ [A]: html('<p>x</p>') }).impl, log });
    const lines = readFileSync(path.join(dir, 'cfp-status.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => l.event), ['refused', 'robots', 'fetch']);
    assert.equal(lines[0].reason, 'allowlist_espn');
    assert.ok(lines.every((l) => l.at === '2026-12-07T17:00:00.000Z'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the shipped example: no live hosts, the default caps, and a missing live file is a setup error', () => {
  const doc = JSON.parse(readFileSync(new URL('../cfp-status.allowlist.example.json', import.meta.url), 'utf8'));
  assert.ok(doc.urls.every((u) => new URL(u.url).hostname.endsWith('.invalid')), 'example hosts only');
  assert.deepEqual(doc.caps, { page_bytes: 1_000_000, page_timeout_ms: 10_000, run_fetches: 25, run_ms: 90_000 });
  assert.deepEqual(loadAllowlist({ urls: [] }).caps, DEFAULT_CAPS);
  assert.equal(loadAllowlist({ urls: [], caps: { run_ms: 600_000 } }).caps.run_ms, 95_000, 'run_ms stays under the runner deadline');
  const home = mkdtempSync(path.join(tmpdir(), 'cfp-home-'));
  try {
    assert.throws(() => readAllowlist({ CREW_HOME: home }), /cfp-status\.allowlist\.json missing/);
    writeFileSync(path.join(home, 'cfp-status.allowlist.json'), JSON.stringify(doc));
    assert.equal(readAllowlist({ CREW_HOME: home }).urls.length, 2);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('helpers: html to text; short names never match', () => {
  assert.equal(htmlToText('<p>A &amp; B</p><script>x()</script>'), 'A & B.');
  assert.equal(htmlToText('<p>One.</p><p>Two</p>'), 'One. Two.');
  assert.equal(excerptsFrom('Texas is questionable for the game today.', matchers([{ name: 'Tex', players: [] }])).length, 0);
});

// ---- missed games (player-card-fix, 2 Dec 2026; cap + rank per the CrewOS ops review of #129) ----
const DATES = ['11-28', '11-22', '11-14', '11-08', '10-31', '10-24', '10-17', '10-10', '10-03', '09-26', '09-19', '09-12'];
const WR = (recYds) => ({ rec: 5, rec_yds: recYds });   // 5 + recYds/10 PPR
const mkRows = (pid, name, team, teamId, games) => games.map((g, i) => ({
  player_id: pid, full_name: name, position: 'WR', abbr: team, team_id: teamId, match_id: 100 + i,
  kickoff_at: `2026-${DATES[i]}T20:00:00Z`, ...(g || {}),
}));

test('missedFrom: the card rule (missed the last game, or 2+ of the last 5); ranked by season PPR avg, streak, latest miss', async () => {
  const { missedFrom, MISSED_SQL } = await import('./cfpStatus.mjs');
  const P = WR(50); const _ = null;   // a played game = 10 PPR; null = no line (DNP)
  const out = missedFrom([
    ...mkRows(18291, 'Malachi Toney', 'MIA', 1, [_, _, _, _, P, P, P, P, P, P, P, P]),        // 8 of 12, out 4 straight, avg 10
    ...mkRows(2, 'Steady Starter', 'MIA', 1, Array(12).fill(P)),                                 // never missed: not a candidate
    ...mkRows(3, 'Two Of Five', 'UGA', 2, [P, _, P, _, P, P, P, P, P, P, P, P]),             // 2 of the last 5, avg 10, streak 0
    ...mkRows(4, 'Depth Catch', 'UGA', 2, [_, _, _, _, _, _, _, _, _, _, _, P]),                 // 1 of 12, avg 10, streak 11
    ...mkRows(5, 'Never Played', 'UGA', 2, Array(12).fill(_)),                                   // played none: not a candidate
    ...mkRows(6, 'Empty Line', 'UGA', 2, [{ rec: 0 }, ...Array(11).fill(WR(250))]),              // a 0-offence line is a DNP; avg 30
  ].reverse());   // row order from the database does not matter
  assert.deepEqual(out.map((m) => [m.player, m.ppr_avg, m.streak, m.last_missed]), [
    ['Empty Line', 30, 1, '2026-11-28'],
    ['Depth Catch', 10, 11, '2026-11-28'],        // three at 10 PPR: the longer streak first
    ['Malachi Toney', 10, 4, '2026-11-28'],
    ['Two Of Five', 10, 0, '2026-11-22'],
  ]);   // Never Played (no game this season) is not a candidate
  assert.deepEqual(out[2], { team: 'MIA', team_id: 1, player: 'Malachi Toney', player_id: 18291, position: 'WR', played: 8, of: 12,
    streak: 4, missed_of_last5: 4, last_played: '2026-10-31', last_missed: '2026-11-28', ppr_avg: 10 });
  assert.deepEqual(missedFrom([]), []);
  // The SQL reads only what crew_reader may read, and the round's own clubs.
  for (const t of ['cfb_player_game_stats', 'cfb_live_player_lines', 'players', 'matches', 'leagues', 'contests']) assert.ok(MISSED_SQL.includes(t), t);
  assert.doesNotMatch(MISSED_SQL, /\b(INSERT|UPDATE|DELETE)\b/i);
});

test('missed: the most recent miss breaks a tie on avg and streak', async () => {
  const { missedFrom } = await import('./cfpStatus.mjs');
  const P = WR(50); const _ = null;
  const out = missedFrom([
    ...mkRows(7, 'Older Miss', 'A', 1, [P, P, _, _, P, P]),
    ...mkRows(8, 'Newer Miss', 'B', 2, [P, _, _, P, P, P]),
  ]);
  assert.deepEqual(out.map((m) => m.player), ['Newer Miss', 'Older Miss']);
});

test('capMissed: at most 20 checked; skipped = N - 20; the next 5 skipped by name', async () => {
  const { capMissed, MISSED_CAP } = await import('./cfpStatus.mjs');
  assert.equal(MISSED_CAP, 20);
  const ranked = Array.from({ length: 27 }, (_, i) => ({ player: `P${i + 1}`, team: 'MIA', team_id: 1 }));
  const c = capMissed(ranked);
  assert.equal(c.candidates, 27); assert.equal(c.checked.length, 20); assert.equal(c.skipped, 7);
  assert.deepEqual(c.checked.map((m) => m.player), ranked.slice(0, 20).map((m) => m.player));
  assert.deepEqual(c.next_skipped, ['P21 (MIA)', 'P22 (MIA)', 'P23 (MIA)', 'P24 (MIA)', 'P25 (MIA)']);
  assert.deepEqual(capMissed(ranked.slice(0, 3)), { candidates: 3, checked: ranked.slice(0, 3), skipped: 0, next_skipped: [] });
});

test('missedByMatch: a prelock run sees ONLY its match\'s two clubs, capped and ranked the same way', async () => {
  const { missedByMatch } = await import('./cfpStatus.mjs');
  const ranked = [
    ...Array.from({ length: 22 }, (_, i) => ({ player: `M${i}`, team: 'MIA', team_id: 1 })),
    { player: 'O1', team: 'OSU', team_id: 2 }, { player: 'U1', team: 'UGA', team_id: 3 },
  ];
  const by = missedByMatch(ranked, [
    { match_id: 900, home_team_id: 1, away_team_id: 2, home: 'MIA', away: 'OSU' },
    { match_id: 901, home_team_id: 3, away_team_id: 4, home: 'UGA', away: 'TEX' },
  ]);
  assert.deepEqual(Object.keys(by), ['900', '901']);
  assert.deepEqual(by['900'].teams, ['MIA', 'OSU']);
  assert.equal(by['900'].candidates, 23); assert.equal(by['900'].checked.length, 20); assert.equal(by['900'].skipped, 3);
  assert.ok(by['900'].checked.every((m) => m.team_id === 1 || m.team_id === 2));
  assert.deepEqual(by['900'].next_skipped, ['M20 (MIA)', 'M21 (MIA)', 'O1 (OSU)']);
  assert.deepEqual(by['901'], { teams: ['UGA', 'TEX'], candidates: 1, checked: [ranked[23]], skipped: 0, next_skipped: [] });
});

test('pprPoints is the round\'s scoring (lib/run/football.js footballLineScore) on every column', async () => {
  const { pprPoints } = await import('./cfpStatus.mjs');
  const { footballLineScore } = await import('../../lib/run/football.js');
  const lines = [
    { pass_att: 30, pass_yds: 287, pass_td: 3, pass_int: 2, rush_car: 6, rush_yds: 41, rush_td: 1, fum_lost: 1 },
    { rec: 9, rec_yds: 133, rec_td: 2, rush_car: 1, rush_yds: -4 },
    { rush_car: 22, rush_yds: 157, rush_td: 2, rec: 3, rec_yds: 18, fum_lost: 2 },
    {},
  ];
  for (const l of lines) assert.equal(pprPoints(l), footballLineScore(null, l), JSON.stringify(l));
});

// ---------------------------------------------------------------------------------------------------
// ROBOTS CACHE (ops review, option a, 7 Dec 2026): ~/crew/cache/robots/<host>, 24 h; an error is 'unknown' for 1 h,
// never an allow; a cache hit is no request and does not count toward run_fetches.
// ---------------------------------------------------------------------------------------------------
const H = 'www.secsports.com';
const ROBOTS = `https://${H}/robots.txt`;
const T0 = Date.parse('2026-12-07T17:00:00Z');
const withCache = async (fn) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cfp-robots-'));
  try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const cacheAt = (dir, t) => makeRobotsCache({ CREW_ROBOTS_CACHE_DIR: dir }, { now: () => t });
const MISSED0 = { candidates: 0, checked: [] };

test('robots cache: the default home is ~/crew/cache/robots/<host>, under CREW_HOME', () => {
  assert.equal(makeRobotsCache({ CREW_HOME: '/srv/crew' }).dir, '/srv/crew/cache/robots');
});

test('robots cache HIT is not counted: no robots request, run_fetches spent on pages only', async () => {
  await withCache(async (dir) => {
    cacheAt(dir, T0 - 3600_000).set(H, 'ok', 'User-agent: *\nDisallow: /private/');
    const urls = Array.from({ length: 4 }, (_, i) => ({ team: null, url: `https://${H}/p${i}` }));
    const allow = ALLOW(urls, { run_fetches: 4 });
    const s = stub(Object.fromEntries(urls.map((u) => [u.url, html('<p>x</p>')])));
    const log = [];
    const res = await collect({ clubs: CLUBS, allow, fetchImpl: s.impl, log: (e) => log.push(e), robotsCache: cacheAt(dir, T0) });
    assert.equal(s.calls.filter((c) => c.url === ROBOTS).length, 0, 'robots.txt came from the cache');
    assert.equal(res.run.fetches, 4, 'all four requests were pages');
    assert.equal(res.run.fetched, 4, 'four pages read under a cap of 4 (it was 3 + robots before)');
    assert.equal(res.run.capped, 0);
    assert.ok(log.some((e) => e.event === 'robots' && e.cache === 'hit' && e.state === 'ok'));
    const sum = summaryOf({ teams: 2, res, excerpts: 0, missed: MISSED0 });
    assert.deepEqual([sum.hosts_checked, sum.pages_fetched], ['1/1', 4]);
    assert.deepEqual(Object.keys(sum).slice(-2), ['hosts_checked', 'pages_fetched'], 'the new fields print last');
    // a cached Disallow is honoured exactly like a fetched one
    assert.equal((await guardedFetch(runFor(ALLOW([{ team: null, url: `https://${H}/private/x` }]), s, { robotsCache: cacheAt(dir, T0) }), `https://${H}/private/x`)).reason, 'robots_disallow');
  });
});

test('robots cache: a cold run fetches, counts and stores {fetched_at, state, body}; a 404 is stored as none', async () => {
  await withCache(async (dir) => {
    const allow = ALLOW([{ team: null, url: A }, { team: null, url: 'https://www.bigten.org/news' }]);
    const s = stub({ [ROBOTS]: { status: 200, type: 'text/plain', body: 'User-agent: *\nAllow: /' }, [A]: html('<p>a</p>'), 'https://www.bigten.org/news': html('<p>b</p>') });
    const res = await collect({ clubs: CLUBS, allow, fetchImpl: s.impl, robotsCache: cacheAt(dir, T0) });
    assert.equal(res.run.fetches, 4, 'two robots + two pages, all counted');
    assert.equal(res.run.pageFetches, 2);
    const e = JSON.parse(readFileSync(path.join(dir, H), 'utf8'));
    assert.deepEqual([e.host, e.fetched_at, e.state, e.body], [H, '2026-12-07T17:00:00.000Z', 'ok', 'User-agent: *\nAllow: /']);
    assert.equal(JSON.parse(readFileSync(path.join(dir, 'www.bigten.org'), 'utf8')).state, 'none');
    assert.equal(summaryOf({ teams: 2, res, excerpts: 0, missed: MISSED0 }).hosts_checked, '2/2');
  });
});

test('robots cache STALE is refetched: ok/none after 24 h, unknown after 1 h; fresh ones are not', async () => {
  await withCache(async (dir) => {
    const run = async (t) => {
      const s = stub({ [ROBOTS]: { status: 200, type: 'text/plain', body: 'User-agent: *\nAllow: /' }, [A]: html('<p>a</p>') });
      await guardedFetch(runFor(ALLOW([{ team: null, url: A }]), s, { robotsCache: cacheAt(dir, t) }), A);
      return s.calls.filter((c) => c.url === ROBOTS).length;
    };
    cacheAt(dir, T0).set(H, 'ok', 'User-agent: *\nAllow: /');
    assert.equal(await run(T0 + ROBOTS_TTL_MS - 1000), 0, 'just under 24 h: the cache');
    assert.equal(await run(T0 + ROBOTS_TTL_MS), 1, 'at 24 h: refetched');
    assert.equal(JSON.parse(readFileSync(path.join(dir, H), 'utf8')).fetched_at, new Date(T0 + ROBOTS_TTL_MS).toISOString(), 'and the entry renewed');
    cacheAt(dir, T0).set(H, 'unknown');
    assert.equal(await run(T0 + ROBOTS_UNKNOWN_TTL_MS - 1000), 0, 'unknown under 1 h: not retried');
    assert.equal(await run(T0 + ROBOTS_UNKNOWN_TTL_MS), 1, 'unknown at 1 h: retried');
    cacheAt(dir, T0).set(H, 'ok', 'x');
    assert.equal(await run(T0 - 60_000), 1, 'an entry from the future is not trusted');
  });
});

test('robots cache: an ERROR is cached as unknown and NEVER as an allow - the host stays disallowed for the hour', async () => {
  await withCache(async (dir) => {
    for (const [why, route] of [['503', { status: 503, type: 'text/plain', body: 'x' }],
      ['403', { status: 403, type: 'text/plain', body: 'x' }],
      ['unreachable', () => { throw new TypeError('fetch failed'); }]]) {
      rmSync(path.join(dir, H), { force: true });
      const s1 = stub({ [ROBOTS]: route, [A]: html('<p>a</p>') });
      const r1 = await guardedFetch(runFor(ALLOW([{ team: null, url: A }]), s1, { robotsCache: cacheAt(dir, T0) }), A);
      assert.equal(r1.reason, 'robots_unavailable', why);
      const e = JSON.parse(readFileSync(path.join(dir, H), 'utf8'));
      assert.deepEqual([e.state, e.body], ['unknown', ''], `${why}: cached unknown, no body`);
      // the next run inside the hour: no robots request, no page request, still refused
      const s2 = stub({ [ROBOTS]: { status: 200, type: 'text/plain', body: 'User-agent: *\nAllow: /' }, [A]: html('<p>a</p>') });
      const r2 = await guardedFetch(runFor(ALLOW([{ team: null, url: A }]), s2, { robotsCache: cacheAt(dir, T0 + 30 * 60_000) }), A);
      assert.equal(r2.reason, 'robots_unavailable', `${why}: still disallowed from the cache`);
      assert.equal(s2.calls.length, 0, `${why}: nothing requested`);
    }
    // a hand-edited or corrupt entry is a miss (refetched), never an allow
    writeFileSync(path.join(dir, H), '{"fetched_at":"2026-12-07T17:00:00Z","state":"allow"}');
    assert.equal(cacheAt(dir, T0).get(H), null, 'an unknown state is not read');
    writeFileSync(path.join(dir, H), 'not json');
    assert.equal(cacheAt(dir, T0).get(H), null);
  });
});

test('robots cache: a capped run caches nothing; a host is a file name, never a path', async () => {
  await withCache(async (dir) => {
    const s = stub({ [A]: html('<p>a</p>') });
    const run = runFor(ALLOW([{ team: null, url: A }], { run_fetches: 1 }), s, { robotsCache: cacheAt(dir, T0) });
    run.fetches = 1; // the budget is already spent
    await guardedFetch(run, A);
    assert.equal(cacheAt(dir, T0).get(H), null, 'nothing decided, nothing stored');
    const c = cacheAt(dir, T0);
    for (const bad of ['..', '../etc', 'a/b', '.hidden', 'UPPER.com']) { c.set(bad, 'ok', 'x'); assert.equal(c.get(bad), null, bad); }
  });
});
