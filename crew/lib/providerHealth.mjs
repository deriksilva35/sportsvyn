// crew/lib/providerHealth.mjs - provider-health: last successful write per feed vs its cadence.
// Reads crew_stats.provider_freshness_v (provider, last_ok_at, max_age_min, expected).
// A feed is STALE when a write is expected right now (a live game, in season, past the morning
// cron) and its last write is older than max_age_min. Cadences: crew/watch-rules.md.
// sat-1: ALSO reads crew_stats.provider_errors_v (the live poller's last provider failure per
// source). A 401 or 403 within AUTH_WINDOW_MIN counts as STALE for that provider whatever its
// age: freshness is max(updated_at) and other writers keep bumping it while the feed is dead.
// Other statuses (5xx) stay informational unless the provider is stale by age too.
// 2 Nov 2026: a 429 counts like a 401/403 (BAD_STATUSES), and when the crew secrets dir holds
// bdl.token the script ALSO probes every BDL endpoint the product uses (crew/lib/bdlProbe.mjs, one
// per_page=1 GET each): a 401/403/429 on any of them is STALE and names the endpoint; a sport whose
// x-ratelimit-remaining is under 10% of x-ratelimit-limit is reported (informational).
import { parseArgs, requireReaderUrl, readToken } from './common.mjs';
import { probeAll, judgeProbe, BAD_STATUSES, endpointsToProbe, mlbOnceCheckDue, MLB_ACTIVE_SQL, MLB_ONCE_CHECK_DATE } from './bdlProbe.mjs';
import { query, num } from './db.mjs';

// RETIRED feeds are dropped from the list entirely (mon-5): 'injuries' was the wire cron, whose
// cron and pages were retired 29 Sep (4093afad) and which nothing reads. Dropped here as well as
// from provider_freshness_v, so a database whose view still lists it reads the same.
export const RETIRED = Object.freeze(['injuries']);
export const AUTH_STATUSES = BAD_STATUSES; // 401, 403, 429
export const AUTH_WINDOW_MIN = 15;

/** PURE. rows: [{ provider, max_age_min, expected, age_min }] (age_min null = never wrote). */
export function summarize(rows, errorRows = []) {
  const list = rows.filter((r) => !RETIRED.includes(r.provider)).map((r) => ({
    provider: r.provider,
    expected: r.expected === true || r.expected === 't' || r.expected === 'true',
    maxAge: num(r.max_age_min),
    age: r.age_min === null || r.age_min === undefined ? null : num(r.age_min),
  }));
  for (const p of list) p.stale = p.expected && (p.age === null || p.age > p.maxAge);
  // Auth errors: [{ provider, endpoint, status, age_min }], newest per provider wins.
  const auth = new Map();
  for (const e of errorRows) {
    const status = num(e.status), age = num(e.age_min);
    if (!AUTH_STATUSES.includes(status) || !(age <= AUTH_WINDOW_MIN)) continue;
    const provider = String(e.provider).toLowerCase();
    if (!auth.has(provider) || age < auth.get(provider).age) auth.set(provider, { provider, endpoint: String(e.endpoint), status, age });
  }
  for (const p of list) { p.authError = auth.get(p.provider) ?? null; if (p.authError) p.stale = true; }
  // A provider with an auth error that freshness does not list still counts (a feed we have no row for).
  const unlisted = [...auth.values()].filter((a) => !list.some((p) => p.provider === a.provider));
  const stale = list.filter((p) => p.stale).length + unlisted.length;
  const considered = list.filter((p) => p.expected);
  const stalest = [...considered]
    .sort((a, b) => (b.age ?? Infinity) - (a.age ?? Infinity) || a.provider.localeCompare(b.provider))[0];
  // AUTH ERRORS OUTRANK AGE: the first auth error (freshest) names itself provider:endpoint:status.
  const firstAuth = [...auth.values()].sort((a, b) => a.age - b.age || a.provider.localeCompare(b.provider))[0];
  const safe = (v) => String(v).replace(/[^A-Za-z0-9_\/-]/g, '');
  return {
    list,
    summary: {
      status: stale ? 'regression' : 'ok',
      providers: list.length,
      stale,
      stalest: firstAuth ? `${safe(firstAuth.provider)}:${safe(firstAuth.endpoint)}:${firstAuth.status}`
        : (stalest ? `${stalest.provider}:${stalest.age === null ? 'never' : stalest.age}` : '-'),
      probe: 'skipped', // main() overwrites both when bdl.token is present
      ratelimit_low: '-',
    },
    code: stale ? 1 : 0,
  };
}

export const SQL = `SELECT provider, max_age_min, expected,
  CASE WHEN last_ok_at IS NULL THEN NULL ELSE floor(extract(epoch FROM (now() - last_ok_at)) / 60)::int END AS age_min
  FROM crew_stats.provider_freshness_v ORDER BY provider`;

export const ERRORS_SQL = `SELECT source, provider, endpoint, status,
  floor(extract(epoch FROM (now() - at)) / 60)::int AS age_min
  FROM crew_stats.provider_errors_v ORDER BY at DESC`;

export async function main({ argv, env }) {
  parseArgs(argv, []);
  const url = requireReaderUrl(env);
  const rows = await query(url, SQL);
  // The view arrives with the next crew-reader-grants run; until then the age check stands alone.
  let errs = [], note = null;
  try { errs = await query(url, ERRORS_SQL); } catch { note = '  (provider_errors_v unavailable: age check only)'; }
  // The BDL probe: key from bdl.token, optional. Probe rows join the poller's as age_min 0.
  const key = readToken('bdl.token', env);
  let probe = null, probeLines = [];
  if (key) {
    // MLB plays/lineups are gated (bdlProbe.mjs): probed only with an MLB match within 14 days, or on
    // the one-day 2027-03-01 check. A gate read that fails opens the gate: an alarm is never lost to it.
    let mlbActive = true;
    try { mlbActive = Number((await query(url, MLB_ACTIVE_SQL))[0]?.n) > 0; } catch { /* fail open */ }
    const endpoints = endpointsToProbe({ mlbActive });
    const results = await probeAll(key, { endpoints });
    probe = judgeProbe(results);
    errs = errs.concat(probe.bad.map((b) => ({ provider: 'bdl', endpoint: b.endpoint, status: b.status, age_min: 0 })));
    probeLines = [
      ...(mlbActive ? [] : [mlbOnceCheckDue() ? `  mlb plays+lineups: one-off ${MLB_ONCE_CHECK_DATE} check` : '  mlb plays+lineups gated off (no MLB match within 14 days)']),
      `bdl probe ${results.length} endpoints: ${probe.bad.length ? `BAD ${probe.bad.map((b) => `${b.endpoint}:${b.status}`).join(' ')}` : 'all ok'}${probe.silent ? ` (no answer from ${probe.silent})` : ''}`,
      ...probe.low.map((l) => `  ratelimit LOW ${l.sport} remaining=${l.remaining} limit=${l.limit}`),
    ];
  } else probeLines = ['bdl probe skipped (no bdl.token in the secrets dir)'];
  const { list, summary, code } = summarize(rows, errs);
  summary.probe = probe ? (probe.bad.length ? 'bad' : 'ok') : 'skipped';
  summary.ratelimit_low = probe?.low.length ? probe.low.map((l) => l.sport).join(',') : '-';
  const lines = list.map((p) => `  ${p.provider.padEnd(10)} ${p.stale ? 'STALE' : 'ok   '} age_min=${p.age ?? 'never'} max=${p.maxAge} expected_now=${p.expected}${p.authError ? ` http_error=${p.authError.endpoint}:${p.authError.status}` : ''}`);
  return { lines: ['provider freshness', ...lines, ...probeLines, ...(note ? [note] : [])], summary, code };
}
