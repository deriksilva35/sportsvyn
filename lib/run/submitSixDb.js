// lib/run/submitSixDb.js - the "Submit six" write (see lib/run/submitSix.js for what the marker is).
// It writes meta.six_submit and NOTHING else: not lineup, not submitted_at (the last-write tie-break), not
// updated_at. Allowed any time before settle, even with some players already locked.

import { sql } from '../db.js';
import { sixTarget } from './entry.js';
import { sportOf, runSport } from './sports.js';
import { sixSignature, submitState } from './submitSix.js';

/** -> { ok: true, submittedAt, state } | { ok: false, reason } (no_board | settled | not_open | not_entered | incomplete) */
export async function submitSix(userId, contestId, { leagueId = null, now = new Date(), joinFirst } = {}) {
  const contest = (await sql`
    SELECT id, sport, board, meta, week, settled, opens_at, season_year FROM contests
     WHERE id = ${Number(contestId)} AND game_type = 'run' LIMIT 1`)[0];
  if (!contest) return { ok: false, reason: 'no_board' };
  if (contest.settled) return { ok: false, reason: 'settled' };
  if (new Date(contest.opens_at).getTime() > new Date(now).getTime()) return { ok: false, reason: 'not_open' };
  const sport = sportOf(contest);
  const target = await sixTarget(Number(userId), contest, leagueId, { joinFirst });
  if (target.refusal) return { ok: false, reason: target.refusal };
  const own = target.kind === 'own' ? target.row : null;
  const [entry] = own ? [{ lineup: own.lineup }] : await sql`
    SELECT lineup FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(userId)}`;
  if (!entry) return { ok: false, reason: 'incomplete' };
  const st = submitState({ lineup: entry.lineup, sport });
  if (st.empty > 0) return { ok: false, reason: 'incomplete', empty: st.empty };
  const at = new Date(now).toISOString();
  const marker = JSON.stringify({ at, sig: sixSignature(entry.lineup, runSport(sport).slots) });
  // jsonb || is shallow: this sets ONE top-level key and leaves every other meta key alone.
  if (own) {
    await sql`UPDATE run_league_sixes SET meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('six_submit', ${marker}::jsonb) WHERE id = ${own.id}`;
  } else {
    await sql`UPDATE contest_entries SET meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('six_submit', ${marker}::jsonb)
               WHERE contest_id = ${contest.id} AND user_id = ${Number(userId)}`;
  }
  return { ok: true, submittedAt: at, state: 'submitted' };
}
