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

// ---- missed games (player-card-fix, 2 Dec 2026) ----
test('missedFrom: the card rule (missed the last game, or 2+ of the last 5) for regulars only, newest first', async () => {
  const { missedFrom, MISSED_SQL } = await import('./cfpStatus.mjs');
  const day = (d) => `2026-${d}T20:00:00Z`;
  const rows = (pid, name, team, played) => played.map((p, i) => ({
    player_id: pid, full_name: name, position: 'WR', abbr: team, match_id: 100 + i,
    kickoff_at: day(['11-28', '11-22', '11-14', '11-08', '10-31', '10-24', '10-17', '10-10', '10-03', '09-26', '09-19', '09-12'][i]), played: p,
  }));
  const T = true; const F = false;
  const out = missedFrom([
    ...rows(18291, 'Malachi Toney', 'MIA', [F, F, F, F, T, T, T, T, T, T, T, T]),   // 8 of 12, out 4 straight
    ...rows(2, 'Steady Starter', 'MIA', [T, T, T, T, T, T, T, T, T, T, T, T]),       // never missed
    ...rows(3, 'Two Of Five', 'UGA', [T, F, T, F, T, T, T, T, T, T, T, T]),          // 2 of the last 5
    ...rows(4, 'Depth Catch', 'UGA', [F, F, F, F, F, F, F, F, F, F, F, T]),          // 1 of 12: not a regular
    ...rows(5, 'Never Played', 'UGA', [F, F, F, F, F, F, F, F, F, F, F, F]),
  ].reverse());   // row order from the database does not matter
  assert.deepEqual(out, [
    { team: 'MIA', player: 'Malachi Toney', player_id: 18291, position: 'WR', played: 8, of: 12, streak: 4, missed_of_last5: 4, last_played: '2026-10-31' },
    { team: 'UGA', player: 'Two Of Five', player_id: 3, position: 'WR', played: 10, of: 12, streak: 0, missed_of_last5: 2, last_played: '2026-11-28' },
  ]);
  assert.deepEqual(missedFrom([]), []);
  // The SQL reads only what crew_reader may read, and the round's own clubs.
  for (const t of ['cfb_player_game_stats', 'cfb_live_player_lines', 'players', 'matches', 'leagues', 'contests']) assert.ok(MISSED_SQL.includes(t), t);
  assert.doesNotMatch(MISSED_SQL, /\b(INSERT|UPDATE|DELETE)\b/i);
});
