// lib/football/advanceKick.js - trigger (a) of the CFP advance (run-cfp-1):
// the live poller calls this with the CFB games it just marked final.
//
// FOR EACH CFP STAGE THOSE GAMES BELONG TO: if the stage's last game is final
// (lib/football/advance.js stageDone), schedule the advance job five minutes
// out. Once per stage and season: `fired` remembers what this process kicked,
// and the transient systemd unit is NAMED for season+stage, so a second kick
// after a poller restart is refused by systemd itself. A failed kick is logged,
// never thrown - the daily timer is the safety net.
//
// THE STAGE of a row is matches.stage once the import has written it, and
// before that the round CFBD named (metadata.cfbd_playoff.round / cfbd_notes):
// the first kick of a round must not wait for the import that the kick starts.
import { stageDone, kickUnitName, ADVANCE_UNIT, KICK_DELAY_SEC } from './advance.js';
import { stageFromRound, stageFromNotes, isStage } from './bracket.js';

const FIRED = new Set();
export function _resetKicks() { FIRED.clear(); }

/** The default launcher: a transient timer that starts the advance unit. */
export async function systemdKick(season, stage, { spawn } = {}) {
  const { spawnSync } = spawn ?? await import('node:child_process');
  const r = spawnSync('systemd-run', ['--user', `--on-active=${KICK_DELAY_SEC}`, `--unit=${kickUnitName(season, stage)}`,
    `--description=Sportsvyn CFP advance (after ${season} ${stage}'s last final)`,
    'systemctl', '--user', 'start', ADVANCE_UNIT], { encoding: 'utf8', timeout: 15000 });
  return { ok: r.status === 0, detail: (r.stderr || r.stdout || '').trim().slice(0, 200) };
}

const stageOfRow = (r) => (isStage(r.stage) ? r.stage
  : (stageFromRound(r.playoff_round) ?? stageFromNotes(r.notes)));

/**
 * @param sql      the poller's PROD client
 * @param finalIds match ids this poll turned final (any league - non-CFB ids match nothing)
 * @returns [{ season, stage, fired, reason }] one entry per CFP stage touched
 */
export async function kickIfStageDone(sql, finalIds = [], { launch = systemdKick, fired = FIRED, log = () => {} } = {}) {
  const ids = [...new Set((finalIds ?? []).filter((x) => x != null).map(Number))];
  if (!ids.length) return [];
  const finals = await sql`
    SELECT m.id, m.season_year, m.stage, m.metadata->'cfbd_playoff'->>'round' AS playoff_round,
           m.metadata->>'cfbd_notes' AS notes
      FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = 'cfb'
     WHERE m.id = ANY(${ids}) AND m.season_phase = 'POST'`;
  const touched = new Map();
  for (const f of finals) {
    const stage = stageOfRow(f);
    if (stage) touched.set(`${f.season_year}:${stage}`, { season: Number(f.season_year), stage });
  }
  const out = [];
  for (const [key, { season, stage }] of touched) {
    if (fired.has(key)) { out.push({ season, stage, fired: false, reason: 'already-kicked' }); continue; }
    const rows = await sql`
      SELECT m.id, m.status, m.stage, m.metadata->'cfbd_playoff'->>'round' AS playoff_round,
             m.metadata->>'cfbd_notes' AS notes
        FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = 'cfb'
       WHERE m.season_year = ${season} AND m.season_phase = 'POST'
         AND (m.stage = ${stage} OR m.metadata->'cfbd_playoff' IS NOT NULL OR m.metadata->'cfbd_notes' IS NOT NULL)`;
    const games = rows.filter((r) => stageOfRow(r) === stage);
    if (!stageDone(stage, games)) { out.push({ season, stage, fired: false, reason: 'stage-not-done' }); continue; }
    fired.add(key);
    let r;
    try { r = await launch(season, stage); } catch (e) { r = { ok: false, detail: String(e?.message ?? e).slice(0, 200) }; }
    log(`[cfb] CFP ${season} ${stage} done: ${r.ok ? `advance kicked in ${KICK_DELAY_SEC}s` : `advance kick FAILED (${r.detail}) - the daily timer will run it`}`);
    out.push({ season, stage, fired: Boolean(r.ok), reason: r.ok ? 'kicked' : 'kick-failed' });
  }
  return out;
}
