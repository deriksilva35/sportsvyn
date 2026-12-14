// lib/football/nflAdvance.js - the NFL ADVANCE: re-running the import that stages the
// playoff bracket and opens The Run's rounds as it fills in (run-nfl-1). The NFL twin
// of lib/football/advance.js (stage-done rule, import output, journal line) plus the
// poller's kick (lib/football/advanceKick.js's twin), keyed by STAGE.
//
// WHAT IT RUNS. scripts/nfl-postseason-import.mjs --prod --apply <season>, DATABASE_URL =
// PROD. Idempotent.
//
// WHEN. Two triggers, one job (services/nfl-advance):
//   a. the live poller, when the LAST game of a stage goes final, five minutes out
//      (kickNflIfStageDone below);
//   b. a daily systemd timer, the safety net.
//
// THE STAGE of a row is matches.stage once the import has written it, and before that
// the round its week names (lib/football/nflBracket.js): the first kick of a round must
// not wait for the import that the kick starts.
import { stageDone, parseImportOutput, journalLine, cfbSeasonOf, KICK_DELAY_SEC } from './advance.js';
import { NFL_STAGES, NFL_STAGE_LABEL, NFL_GAMES_IN_STAGE, isNflStage, stageFromWeek, superBowlWeek } from './nflBracket.js';

export const NFL_ADVANCE_UNIT = 'sportsvyn-nfl-advance@event.service';
export const nflKickUnitName = (season, stage) => `sportsvyn-nfl-advance-kick-${season}-${stage}`;
const LABELS = Object.values(NFL_STAGE_LABEL).map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

/** The NFL's season of an instant: Jan-Jun is the autumn's season (the CFP's rule, exactly). */
export const nflSeasonOf = cfbSeasonOf;

/** Is this NFL stage over? The CFP's rule with the NFL's counts (6 / 4 / 2 / 1). */
export const nflStageDone = (stage, games = []) => stageDone(stage, games, { gamesIn: NFL_GAMES_IN_STAGE });

/** The NFL import's output, read (same shape as the CFP's, plus `held`). */
export const parseNflImportOutput = (text = '') => parseImportOutput(text, { labels: LABELS });

/** [nfl-advance] event staged 6 / opened {run rounds 1} / unplaced none [/ HELD why] */
export const nflJournalLine = (s, { trigger = 'manual' } = {}) => journalLine(s, { trigger, prefix: 'nfl-advance' });

const FIRED = new Set();
export function _resetNflKicks() { FIRED.clear(); }

/** The default launcher: a transient timer that starts the NFL advance unit. */
export async function nflSystemdKick(season, stage, { spawn } = {}) {
  const { spawnSync } = spawn ?? await import('node:child_process');
  const r = spawnSync('systemd-run', ['--user', `--on-active=${KICK_DELAY_SEC}`, `--unit=${nflKickUnitName(season, stage)}`,
    `--description=Sportsvyn NFL advance (after ${season} ${stage}'s last final)`,
    'systemctl', '--user', 'start', NFL_ADVANCE_UNIT], { encoding: 'utf8', timeout: 15000 });
  return { ok: r.status === 0, detail: (r.stderr || r.stdout || '').trim().slice(0, 200) };
}

/** PURE. A row's stage: the stored one, else its week's. */
export const nflStageOfRow = (r, sbWeek) => (isNflStage(r.stage) ? r.stage : stageFromWeek(r.week, { sbWeek }));

/**
 * @param sql      the poller's PROD client
 * @param finalIds match ids this poll turned final (any league - non-NFL ids match nothing)
 * @returns [{ season, stage, fired, reason }] one entry per NFL stage touched
 */
export async function kickNflIfStageDone(sql, finalIds = [], { launch = nflSystemdKick, fired = FIRED, log = () => {} } = {}) {
  const ids = [...new Set((finalIds ?? []).filter((x) => x != null).map(Number))];
  if (!ids.length) return [];
  const finals = await sql`
    SELECT m.id, m.season_year, m.stage, m.week
      FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = 'nfl'
     WHERE m.id = ANY(${ids}) AND m.season_phase = 'POST'`;
  if (!finals.length) return [];
  const out = [];
  for (const season of [...new Set(finals.map((f) => Number(f.season_year)))]) {
    const rows = await sql`
      SELECT m.id, m.status, m.stage, m.week
        FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = 'nfl'
       WHERE m.season_year = ${season} AND m.season_phase = 'POST'`;
    const sbWeek = superBowlWeek(rows.map((r) => r.week));
    const touched = new Set(finals.filter((f) => Number(f.season_year) === season).map((f) => nflStageOfRow(f, sbWeek)).filter(Boolean));
    for (const stage of NFL_STAGES.filter((s) => touched.has(s))) {
      const key = `${season}:${stage}`;
      if (fired.has(key)) { out.push({ season, stage, fired: false, reason: 'already-kicked' }); continue; }
      const games = rows.filter((r) => nflStageOfRow(r, sbWeek) === stage);
      if (!nflStageDone(stage, games)) { out.push({ season, stage, fired: false, reason: 'stage-not-done' }); continue; }
      fired.add(key);
      let r;
      try { r = await launch(season, stage); } catch (e) { r = { ok: false, detail: String(e?.message ?? e).slice(0, 200) }; }
      log(`[nfl] playoffs ${season} ${stage} done: ${r.ok ? `advance kicked in ${KICK_DELAY_SEC}s` : `advance kick FAILED (${r.detail}) - the daily timer will run it`}`);
      out.push({ season, stage, fired: Boolean(r.ok), reason: r.ok ? 'kicked' : 'kick-failed' });
    }
  }
  return out;
}
