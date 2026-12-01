// crew/lib/cfpStatus.test.mjs - cfp-status fetches ONLY the allow-list: off-list refused, a redirect
// off the list refused (not followed), ESPN refused even when listed. No network: fetch is injected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAllowlist, readAllowlist, refusal, guardedFetch, collect, excerptsFrom, matchers, htmlToText, isEspn } from './cfpStatus.mjs';

const SITES = loadAllowlist({ sites: [
  { host: 'www.secsports.com', path_prefixes: ['/reports', '/news'] },
  { host: 'collegefootballplayoff.com', path_prefixes: ['/news/'] },
] }).sites;

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const r = routes[url];
    if (!r) return new Response('nope', { status: 404, headers: { 'content-type': 'text/html' } });
    if (r.redirect) return new Response(null, { status: 302, headers: { location: r.redirect } });
    return new Response(r.body, { status: 200, headers: { 'content-type': r.type ?? 'text/html; charset=utf-8' } });
  };
  return { impl, calls };
}

test('an off-list URL is refused before any request', async () => {
  const CLUBS = [{ name: 'Texas', players: [] }];
  for (const [url, why] of [
    ['https://www.secsports.com/admin', 'off_list'],          // on-list host, off-list path
    ['https://evil.example/reports', 'off_list'],
    ['http://www.secsports.com/reports', 'not_https'],
    ['https://secsports.com/reports', 'off_list'],            // host must match exactly
    ['https://www.secsports.com:8443/reports', 'off_list'],
    ['https://u:p@www.secsports.com/reports', 'off_list'],
  ]) {
    const { impl, calls } = fakeFetch({});
    const r = await guardedFetch(url, SITES, { fetchImpl: impl });
    assert.deepEqual([r.ok, r.kind, r.reason], [false, 'refused', why], url);
    assert.equal(calls.length, 0, `${url} made a request`);
  }
  assert.equal(refusal('https://www.secsports.com/reports/football-week-14', SITES), null);
  // article_prefixes: on the list for a followed link, never fetched as a seed
  const withArt = loadAllowlist({ sites: [{ host: 'theacc.com', path_prefixes: ['/sports/fb'], article_prefixes: ['/news/'] }] }).sites;
  assert.equal(refusal('https://theacc.com/news/2026/12/1/fb-injury.aspx', withArt), null);
  const seeds = fakeFetch({});
  await collect({ clubs: CLUBS, sites: withArt, fetchImpl: seeds.impl });
  assert.deepEqual(seeds.calls.map((c) => c.url), ['https://theacc.com/sports/fb']);
});

test('a redirect OFF the list is refused and never followed; an on-list redirect is followed', async () => {
  const off = fakeFetch({ 'https://www.secsports.com/news': { redirect: 'https://tracker.example/x' } });
  const r = await guardedFetch('https://www.secsports.com/news', SITES, { fetchImpl: off.impl });
  assert.deepEqual([r.ok, r.kind, r.reason, r.url], [false, 'refused', 'redirect_off_list', 'https://tracker.example/x']);
  assert.deepEqual(off.calls.map((c) => c.url), ['https://www.secsports.com/news']);
  assert.equal(off.calls[0].init.redirect, 'manual', 'redirects are never followed by fetch itself');
  assert.equal(off.calls[0].init.method, 'GET');

  const espn = fakeFetch({ 'https://www.secsports.com/news': { redirect: 'https://www.espn.com/college-football/' } });
  const e = await guardedFetch('https://www.secsports.com/news', SITES, { fetchImpl: espn.impl });
  assert.equal(e.reason, 'redirect_espn');
  assert.equal(espn.calls.length, 1);

  const on = fakeFetch({ 'https://www.secsports.com/news': { redirect: '/news/2026' }, 'https://www.secsports.com/news/2026': { body: '<p>ok</p>' } });
  const ok = await guardedFetch('https://www.secsports.com/news', SITES, { fetchImpl: on.impl });
  assert.deepEqual([ok.ok, ok.url], [true, 'https://www.secsports.com/news/2026']);
});

test('ESPN is refused even when someone puts it on the list', async () => {
  const { sites, refused } = loadAllowlist({ sites: [
    { host: 'www.espn.com', path_prefixes: ['/'] }, { host: 'espncdn.com', path_prefixes: ['/'] }, { host: 'www.secsports.com', path_prefixes: ['/news'] }] });
  assert.deepEqual(sites.map((s) => s.host), ['www.secsports.com']);
  assert.deepEqual(refused, [{ host: 'www.espn.com', reason: 'espn' }, { host: 'espncdn.com', reason: 'espn' }]);
  // and at fetch time, whatever the list says
  const forced = [{ host: 'www.espn.com', path_prefixes: ['/'] }];
  const { impl, calls } = fakeFetch({});
  const r = await guardedFetch('https://www.espn.com/college-football/injuries', forced, { fetchImpl: impl });
  assert.equal(r.reason, 'espn');
  assert.equal(calls.length, 0);
  assert.ok(isEspn('ESPN.com') && isEspn('a.espncdn.com') && !isEspn('secsports.com'));
});

test('the size cap drops the rest of a huge page; non-text is not read', async () => {
  const big = fakeFetch({ 'https://www.secsports.com/news': { body: 'x'.repeat(200_000) }, 'https://www.secsports.com/reports': { body: 'PDF', type: 'application/pdf' } });
  const r = await guardedFetch('https://www.secsports.com/news', SITES, { fetchImpl: big.impl, maxBytes: 50_000 });
  assert.ok(r.ok && r.text.length < 200_000 && r.text.length >= 50_000);
  const pdf = await guardedFetch('https://www.secsports.com/reports', SITES, { fetchImpl: big.impl });
  assert.deepEqual([pdf.ok, pdf.reason], [false, 'not_text']);
});

const CLUBS = [{ abbr: 'TEX', name: 'Texas', school: 'Texas', players: ['Arch Manning', 'Quintrevion Wisner'] }, { abbr: 'UGA', name: 'Georgia', school: 'Georgia', players: [] }];

test('excerpts: an availability word AND an alive club or player, one sentence, exact URL', async () => {
  const page = `<html><script>var out = "Texas is out";</script><body>
    <p>Texas quarterback Arch Manning is questionable for Saturday with an ankle injury.</p>
    <p>Georgia won the game easily last week.</p>
    <p>Quintrevion Wisner has opted out of the remainder of the season to prepare for the draft.</p>
    <p>Alabama's star is out for the season.</p>
    <a href="/news/2026/12/02/texas-availability">Texas availability update</a>
    <a href="https://elsewhere.example/texas">Texas elsewhere</a></body></html>`;
  const art = '<p>Arch Manning returns to practice and will play, the Texas staff said.</p>';
  const { impl, calls } = fakeFetch({ 'https://www.secsports.com/news': { body: page }, 'https://www.secsports.com/news/2026/12/02/texas-availability': { body: art } });
  const sites = loadAllowlist({ sites: [{ host: 'www.secsports.com', path_prefixes: ['/news'] }] }).sites;
  const res = await collect({ clubs: CLUBS, sites, fetchImpl: impl, now: () => new Date('2026-12-02T17:00:00Z') });
  assert.ok(!calls.some((c) => c.url.includes('elsewhere.example')), 'an off-list link is never followed');
  assert.deepEqual(res.items.map((i) => [i.team, i.url.replace('https://www.secsports.com', ''), i.excerpt]), [
    ['Texas', '/news', 'Texas quarterback Arch Manning is questionable for Saturday with an ankle injury.'],
    ['Texas', '/news', 'Quintrevion Wisner has opted out of the remainder of the season to prepare for the draft.'],
    ['Texas', '/news/2026/12/02/texas-availability', 'Arch Manning returns to practice and will play, the Texas staff said.'],
  ]);
  assert.ok(res.items.every((i) => i.fetched_at === '2026-12-02T17:00:00.000Z'));
  assert.equal(res.fetched, 2);
});

test('no alive club = nothing fetched at all', async () => {
  const { impl, calls } = fakeFetch({});
  const res = await collect({ clubs: [], sites: SITES, fetchImpl: impl });
  assert.deepEqual([res.items, calls.length], [[], 0]);
});

test('the shipped allow-list loads, has no ESPN, and every site is https-servable host + "/" prefixes', () => {
  const doc = JSON.parse(readFileSync(new URL('../cfp-status-allowlist.json', import.meta.url), 'utf8'));
  assert.ok(![...doc.sites, ...doc.teams].some((e) => /espn/i.test(e.host)), 'no ESPN host');
  const { sites, refused } = readAllowlist();
  assert.deepEqual(refused, []);
  assert.ok(sites.length >= 11);
  assert.ok(sites.some((s) => s.host === 'www.secsports.com' && s.path_prefixes.includes('/reports')));
  assert.equal(doc.teams.length, 12, 'a placeholder per CFP team, filled Dec 6');
});

test('helpers: html to text drops scripts; matchers skip short names', () => {
  assert.equal(htmlToText('<p>A &amp; B</p><script>x()</script>'), 'A & B.');
  assert.equal(htmlToText('<p>One.</p><p>Two</p>'), 'One. Two.');
  assert.equal(excerptsFrom('Texas is questionable for the game today.', matchers([{ name: 'Tex', players: [] }])).length, 0);
});
