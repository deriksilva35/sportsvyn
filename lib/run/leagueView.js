// lib/run/leagueView.js - the football Run board's league and column rules. PURE.
//
//   boardLeagueHref(base, id)         where a joined league lands: `${base}/board?league=<id>`
//   previewColumns(sport, contests)   a TEST run's round columns, headed RD 1 / RD 2 (label: TEST RD 1 / 2)
//   countsForMember(lockAt, joinedAt) a round counts in a league for a member who joined before it locked

import { runSport } from './sports.js';

export const boardLeagueHref = (base, leagueId) => `${base}/board?league=${encodeURIComponent(String(leagueId))}`;

/**
 * THE KEY IS THE ONE runBoard WRITES: a preview round has no week, so its cell
 * lands in spec.rounds[meta.roundIndex - 1] (264 = roundIndex 1 = wild_card,
 * 263 = roundIndex 2 = divisional). The HEAD is the contest's own meta.label.
 * Returns null when there is nothing to label (the caller keeps the real four).
 *
 * @param contests [{ label, roundIndex }]
 */
export function previewColumns(sport, contests = []) {
  const spec = runSport(sport);
  const seen = new Set();
  const cols = [];
  for (const c of [...contests].sort((a, b) => (Number(a.roundIndex) || 0) - (Number(b.roundIndex) || 0))) {
    const round = spec.rounds[Number(c.roundIndex) - 1];
    if (!round || !c.label || seen.has(round)) continue;
    seen.add(round);
    // THE HEAD IS "RD 1", not "TEST RD 1" (Derik, 3 Dec: it wrapped mid-label); the PREVIEW tag
    // already says it is a test. The full label stays on `label`.
    cols.push({ round, short: String(c.label).replace(/^TEST\s+/i, ''), label: String(c.label) });
  }
  return cols.length ? cols : null;
}

/**
 * LATE JOINERS SCORE FROM THE ROUND THEY JOIN. A round that locked before the
 * member joined the league is not in that league's board for them; one still
 * open when they joined is. Anything undated counts (no lock to compare).
 */
export function countsForMember(lockAt, joinedAt) {
  if (lockAt == null || joinedAt == null) return true;
  return new Date(lockAt).getTime() >= new Date(joinedAt).getTime();
}

/**
 * Where a joined Run football league lands: its board ("/run/nfl/board?league=<id>"), else null (the
 * league home). `games` is player_league_games rows ({ game_type, sport }).
 */
export function runBoardHrefFor(leagueId, games = []) {
  const g = (games ?? []).find((r) => r.game_type === 'run' && (r.sport === 'cfb' || r.sport === 'nfl'));
  if (!g) return null;
  return boardLeagueHref(g.sport === 'nfl' ? '/run/nfl' : '/run/cfp', leagueId);
}

/** A TEST run's rounds still to settle: its own preview contests ({ settled }), not the real four. */
export const previewRoundsLeft = (contests = []) => (contests ?? []).filter((c) => c?.settled !== true).length;
