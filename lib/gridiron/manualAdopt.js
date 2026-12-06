// lib/gridiron/manualAdopt.js - a hand-entered postseason game gives way to CFBD's, IN PLACE. PURE.
//
// THE FALLBACK (CFP launch, 6 Dec 2026): if CFBD has not listed the CFP games
// by a deadline, scripts/cfp-manual-schedule.mjs inserts them from the announced
// schedule with external_ids.source = 'manual' and no cfbd_game_id. When CFBD
// lists a game later, the sync must not insert a SECOND row for it: a Run round
// opened on the manual row holds its match id in contests.meta.matchIds, and a
// duplicate would leave that round scoring a row nobody updates.
//
// So the CFBD game ADOPTS the manual row: the sync stamps cfbd_game_id onto it,
// drops the 'manual' mark, and its ordinary upsert then rewrites teams, kickoff,
// status and metadata. The match id and slug never change.
//
// WHICH ROW. Only unclaimed manual rows (source 'manual', no cfbd_game_id) of the
// same league and season, phase POST, kicking off within ADOPT_WINDOW_H of the
// CFBD game. Within that:
//   1. both clubs known on both sides and the same pair (either order), or
//   2. exactly one row that shares a club with the CFBD game (a quarterfinal
//      row carries its bye team before the first round is played), or
//   3. exactly one row whose bowl name appears in CFBD's notes, or
//   4. exactly one row in the window at all.
// Anything else is AMBIGUOUS: no adoption, and the caller does not insert the
// CFBD game either (a duplicate is the one outcome this exists to prevent) -
// it reports it, and a human resolves it.

export const MANUAL_SOURCE = 'manual';
export const ADOPT_WINDOW_H = 12;

const sameTeam = (a, b) => a != null && b != null && String(a) === String(b);

/**
 * game: { homeTeamId, awayTeamId, kickoffAt, notes }
 * rows: unclaimed manual rows [{ id, home_team_id, away_team_id, kickoff_at, metadata }]
 * -> { row } | { ambiguous: [ids] } | null (no candidate: an ordinary new game)
 */
export function pickManualRow(game, rows = []) {
  const t = new Date(game?.kickoffAt).getTime();
  if (!Number.isFinite(t)) return null;
  const near = (rows ?? []).filter((r) => {
    const k = new Date(r.kickoff_at).getTime();
    return Number.isFinite(k) && Math.abs(k - t) <= ADOPT_WINDOW_H * 3_600_000;
  });
  if (!near.length) return null;
  const g = [game.homeTeamId, game.awayTeamId];

  const pair = near.filter((r) => r.home_team_id != null && r.away_team_id != null
    && ((sameTeam(r.home_team_id, g[0]) && sameTeam(r.away_team_id, g[1]))
      || (sameTeam(r.home_team_id, g[1]) && sameTeam(r.away_team_id, g[0]))));
  if (pair.length === 1) return { row: pair[0] };
  if (pair.length > 1) return { ambiguous: pair.map((r) => r.id) };

  const shares = near.filter((r) => g.some((x) => sameTeam(x, r.home_team_id) || sameTeam(x, r.away_team_id)));
  if (shares.length === 1) return { row: shares[0] };
  if (shares.length > 1) return { ambiguous: shares.map((r) => r.id) };

  const notes = String(game.notes ?? '').toLowerCase();
  const bowl = near.filter((r) => {
    const b = String(r.metadata?.bowl ?? '').trim().toLowerCase();
    return b && notes.includes(b);
  });
  if (bowl.length === 1) return { row: bowl[0] };

  if (near.length === 1) return { row: near[0] };
  return { ambiguous: near.map((r) => r.id) };
}
