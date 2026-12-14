// lib/football/advance.js - the CFP ADVANCE: re-running the import that stages
// the bracket and opens The Run's rounds as it fills in (run-cfp-1, piece E).
// The analogue of lib/mlb/advance.js, keyed by STAGE, not by ET day: a CFP
// round is 1-4 games spread over up to ten days, so "the day is over" means
// nothing and "the round's last game is final" is the event.
//
// WHAT IT RUNS. scripts/cfb-postseason-import.mjs --prod --apply <season>, with
// DATABASE_URL = PROD (the import refuses otherwise). Idempotent.
//
// WHEN. Two triggers, one job (services/cfb-advance):
//   a. the live poller, when the LAST game of a stage goes final (lib/football/
//      advanceKick.js), five minutes out;
//   b. a daily systemd timer, the safety net.
//
// PURE: the stage-done rule, the import's output parsed, the journal line.
import { GAMES_IN_STAGE, STAGE_LABEL, STAGES } from './bracket.js';

/** Statuses that mean a game will not be played later. */
const DONE = new Set(['final', 'cancelled', 'not_needed', 'postponed', 'suspended']);

/**
 * IS THIS STAGE OVER? `games` is every row staged with it this season. Over
 * means the whole round is on the books (the full count - a round whose games
 * are not all listed yet is not over, whatever the listed ones say), at least
 * one final, and nothing live or still to play.
 */
export function stageDone(stage, games = [], { gamesIn = GAMES_IN_STAGE } = {}) {
  const want = gamesIn[stage];
  if (!want || games.length < want) return false;
  if (!games.some((g) => g?.status === 'final')) return false;
  return games.every((g) => DONE.has(g?.status));
}

/**
 * The CFP season of an instant. The January games belong to the season that
 * started in the autumn (Risk 8 in docs/design/football-run-seam.md).
 */
export function cfbSeasonOf(date = new Date()) {
  const d = new Date(date);
  return d.getUTCMonth() <= 5 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
}

const num = (s) => (s == null ? 0 : Number(s) || 0);
const LABELS = Object.values(STAGE_LABEL).map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

/**
 * THE IMPORT'S OUTPUT, READ. Fixed shape (scripts/cfb-postseason-import.mjs):
 *   staged    games in the round table
 *   unplaced  CFP games the import would not place - the failure that needs a human
 *   opened    Run rounds this run CREATED
 */
export function parseImportOutput(text = '', { labels = LABELS } = {}) {
  const out = { applied: false, staged: 0, restaged: 0, seeded: 0, unplaced: [], opened: { runRounds: 0, rounds: [] }, refusedToRun: null, held: null };
  let section = null;
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/\s+$/, '');
    const refuse = /^REFUSE: (.*)$/.exec(line.trim());
    if (refuse && !out.refusedToRun) out.refusedToRun = refuse[1];
    // THE NFL IMPORT's "HELD  run rounds not opened: <why>" - the staging went ahead, the opening did not.
    const held = /^ {2}HELD\s+(.*)$/.exec(line);
    if (held && !out.held) out.held = held[1];
    const round = new RegExp(`^ {2}(${labels})\\s+(\\d+)`).exec(line);
    if (round) { out.staged += num(round[2]); continue; }
    const app = /^APPLIED\s+staged (\d+) \| seeds (\d+)/.exec(line);
    if (app) { out.applied = true; out.restaged = num(app[1]); out.seeded = num(app[2]); continue; }
    if (/^ {2}COULD NOT PLACE/.test(line)) { section = 'unplaced'; continue; }
    if (/^ {2}the run/.test(line)) { section = 'run'; continue; }
    if (/^ {2}\S/.test(line) && !/^ {4}/.test(line)) section = section === 'unplaced' ? null : section;
    if (section === 'unplaced') {
      const m = /^ {4}(\S+)\s+\[/.exec(line);
      if (m && !out.unplaced.includes(m[1])) out.unplaced.push(m[1]);
      continue;
    }
    if (section === 'run' && /\bCREATED\b/.test(line)) {
      out.opened.runRounds += 1;
      const r = /^ {4}(\S+)\s+CREATED\b/.exec(line);
      if (r) out.opened.rounds.push(r[1]);
    }
  }
  return out;
}

/**
 * ONE JOURNAL LINE PER RUN, fixed shape:
 *   [cfb-advance] event staged 4 / opened {run rounds 1} / unplaced none
 */
export function journalLine(s, { trigger = 'manual', prefix = 'cfb-advance' } = {}) {
  if (s.refusedToRun) return `[${prefix}] ${trigger} REFUSED: ${s.refusedToRun}`;
  if (!s.applied) return `[${prefix}] ${trigger} DID NOT APPLY (no APPLIED line in the import output)`;
  const unplaced = s.unplaced.length ? `UNPLACED ${s.unplaced.join(', ')}` : 'unplaced none';
  const held = s.held ? ` / HELD ${s.held}` : '';
  const cfbd = s.listed == null ? '' : ` / cfbd cfp games ${s.listed}${s.listing === 'overdue' ? ' OVERDUE' : ''}`;
  return `[${prefix}] ${trigger} staged ${s.staged} / opened {run rounds ${s.opened.runRounds}} / ${unplaced}${held}${cfbd}`;
}

// ---------------------------------------------------------------------------
// THE TWO OPERATOR CHECKS (Derik, 6 Dec 2026). Durable: they ride this daily
// job, not a session. Nothing here inserts or flips anything - it tells Derik.
// ---------------------------------------------------------------------------

/**
 * When the CFP games must be in CFBD by, per season (an ISO instant). Past it with
 * none listed, the job pushes + emails "run the manual fallback" once a day
 * (scripts/cfp-manual-schedule.mjs; CLAUDE.md, "CFP: the two daily checks").
 * Thu 10 Dec 2026 12:00 PT.
 */
export const CFP_LISTING_DEADLINE = Object.freeze({ 2026: '2026-12-10T20:00:00Z' });

/**
 * PURE. listed = CFP games with a cfbd_game_id in our matches for the season.
 * -> 'listed' | 'waiting' (none yet, before the deadline) | 'overdue' (none, at/after it)
 *  | 'no-deadline' (a season with no deadline set: log only).
 */
export function listingVerdict({ listed, now = new Date(), deadline = null }) {
  if (Number(listed) > 0) return 'listed';
  if (!deadline) return 'no-deadline';
  return new Date(now).getTime() >= new Date(deadline).getTime() ? 'overdue' : 'waiting';
}

/** The ET calendar day of an instant, for once-a-day event ids. */
export const etDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(now));

/** Push event ids: once per day while overdue; once ever for Rd 1 (the push ledger dedupes by id). */
export const unlistedEventId = (season, now = new Date()) => `ops-cfp-unlisted:${season}:${etDay(now)}`;
export const roundOpenEventId = (season, round) => `ops-cfp-round-open:${season}:${round}`;

/** The SQL the job runs (read-only): CFP games CFBD has listed, i.e. rows carrying a cfbd_game_id. */
export const LISTED_SQL = `SELECT count(*)::int AS n FROM matches m JOIN leagues l ON l.id = m.league_id
  WHERE l.slug = 'cfb' AND m.season_year = $1 AND m.season_phase = 'POST'
    AND m.external_ids ? 'cfbd_game_id'
    AND (m.metadata ? 'cfbd_playoff' OR m.metadata->>'cfbd_notes' ILIKE '%college football playoff%')`;

/** The transient unit that kicks the job for one stage: its name is what makes "once per stage" hold across poller restarts. */
export const kickUnitName = (season, stage) => `sportsvyn-cfb-advance-kick-${season}-${stage}`;
export const ADVANCE_UNIT = 'sportsvyn-cfb-advance@event.service';
export const KICK_DELAY_SEC = 300;
export { STAGES };
