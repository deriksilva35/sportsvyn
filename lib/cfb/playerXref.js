// lib/cfb/playerXref.js - BDL ncaaf player id -> CFBD-keyed players.id.
//
// The two providers share no player id, so a live BDL line (cfb_live_player_lines,
// migration 080) cannot be scored to a players row until we hold the bridge:
// players.external_ids.bdl_ncaaf (unique, migration 155).
//
// POSTURE (lib/gridiron/nameMatch.js): exact or context match only.
//   1. normalized name equal (accents, punctuation, ONE generational suffix dropped)
//      AND the player is on the same club the BDL line says (current_team_id).
//   2. If that leaves several, a tie-break on position then jersey number; if it
//      still leaves several it is AMBIGUOUS and skipped.
//   A name that matches only on ANOTHER club is UNMATCHED, never a name-only guess.
//   Two BDL ids resolving to one players row are both CONFLICTS and both skipped.
// Nothing ambiguous or unmatched is ever written; it comes back in the report.
//
// The write merges ONE scalar key into external_ids with a top-level jsonb `||`
// (no nesting, so the CLAUDE.md shallow-merge trap does not apply: every other
// key survives) and never overwrites an existing bdl_ncaaf.

import { normalizeName } from '../gridiron/nameMatch.js';

export const WRITE_BATCH = 500;

/**
 * Pure. identities: [{ bdlId, firstName, lastName, position, jersey, teamId }]
 * players: [{ id, fullName, position, jersey, teamId, bdlNcaaf }]
 * -> { matched, already, ambiguous, unmatched, conflicts }
 */
export function matchIdentities(identities, players) {
  const byTeamName = new Map();
  for (const p of players) {
    const k = `${p.teamId}|${normalizeName(p.fullName)}`;
    (byTeamName.get(k) ?? byTeamName.set(k, []).get(k)).push(p);
  }
  const matched = [], already = [], ambiguous = [], unmatched = [];
  for (const i of identities) {
    const label = `${i.firstName ?? ''} ${i.lastName ?? ''}`.trim();
    let cands = byTeamName.get(`${i.teamId}|${normalizeName(label)}`) ?? [];
    let via = 'name+team';
    if (cands.length > 1) {
      const pos = cands.filter((c) => c.position && i.position && c.position.toUpperCase() === i.position.toUpperCase());
      if (pos.length >= 1 && pos.length < cands.length) { cands = pos; via = 'name+team+position'; }
    }
    if (cands.length > 1) {
      const jer = cands.filter((c) => c.jersey != null && i.jersey != null && String(c.jersey) === String(i.jersey));
      if (jer.length >= 1 && jer.length < cands.length) { cands = jer; via = 'name+team+jersey'; }
    }
    if (cands.length === 0) { unmatched.push({ ...i, name: label }); continue; }
    if (cands.length > 1) { ambiguous.push({ ...i, name: label, candidates: cands.map((c) => c.id) }); continue; }
    const p = cands[0];
    if (p.bdlNcaaf != null) {
      if (String(p.bdlNcaaf) === String(i.bdlId)) already.push({ ...i, name: label, playerId: p.id });
      else ambiguous.push({ ...i, name: label, candidates: [p.id], reason: `player already carries bdl_ncaaf ${p.bdlNcaaf}` });
      continue;
    }
    matched.push({ ...i, name: label, playerId: p.id, via });
  }
  // One players row claimed by two BDL ids: neither is trusted.
  const claim = new Map();
  for (const m of matched) (claim.get(m.playerId) ?? claim.set(m.playerId, []).get(m.playerId)).push(m);
  const conflicts = [], good = [];
  for (const ms of claim.values()) {
    if (ms.length > 1) conflicts.push(...ms); else good.push(ms[0]);
  }
  return { matched: good, already, ambiguous, unmatched, conflicts };
}

/** The AP Top-N club ids for the newest week of a season (the CFP-likely set). */
export async function topTeamIds(sql, season, n = 12) {
  const rows = await sql`
    SELECT team_id FROM ap_rankings
     WHERE season = ${season} AND season_type = 'regular'
       AND week = (SELECT max(week) FROM ap_rankings WHERE season = ${season} AND season_type = 'regular')
     ORDER BY rank ASC, team_id ASC LIMIT ${n}`;
  return rows.map((r) => r.team_id);
}

/**
 * Distinct BDL identities seen in the live lines, one per (bdl_player_id, club)
 * so each is matched on the club it was seen with. teamIds null = every club.
 * Lines with no resolved team are excluded: a wrong team is worse than an
 * absent one (migration 080).
 */
export async function loadIdentities(sql, { teamIds = null } = {}) {
  const rows = await sql`
    SELECT DISTINCT ON (bdl_player_id, team_id)
           bdl_player_id, first_name, last_name, position, jersey_number, team_id
      FROM cfb_live_player_lines
     WHERE team_id IS NOT NULL
       AND lower(coalesce(last_name, '')) <> 'team'   -- the feed's per-club pseudo-row, not a person
       AND (${teamIds}::int[] IS NULL OR team_id = ANY(${teamIds}::int[]))
     ORDER BY bdl_player_id, team_id, updated_at DESC`;
  return rows.map((r) => ({
    bdlId: Number(r.bdl_player_id), firstName: r.first_name, lastName: r.last_name,
    position: r.position, jersey: r.jersey_number, teamId: r.team_id,
  }));
}

export async function loadPlayers(sql, { teamIds = null } = {}) {
  const rows = await sql`
    SELECT p.id, p.full_name, p.position, p.current_team_jersey_number AS jersey,
           p.current_team_id AS team_id, p.external_ids->>'bdl_ncaaf' AS bdl_ncaaf
      FROM players p
      JOIN teams t ON t.id = p.current_team_id
      JOIN leagues l ON l.id = t.league_id
     WHERE l.slug = 'cfb'
       AND (${teamIds}::int[] IS NULL OR p.current_team_id = ANY(${teamIds}::int[]))`;
  return rows.map((r) => ({
    id: r.id, fullName: r.full_name, position: r.position, jersey: r.jersey,
    teamId: r.team_id, bdlNcaaf: r.bdl_ncaaf,
  }));
}

/**
 * Write matches in batches. Resumable and idempotent: the WHERE skips any row
 * that already has a bdl_ncaaf, so a re-run only does what is left. dryRun
 * (the default) writes nothing. Returns the number of rows updated.
 */
export async function applyMatches(sql, matches, { dryRun = true, batch = WRITE_BATCH, onBatch = () => {} } = {}) {
  if (dryRun) return 0;
  let written = 0;
  for (let i = 0; i < matches.length; i += batch) {
    const chunk = matches.slice(i, i + batch);
    const ids = chunk.map((m) => m.playerId);
    const bdl = chunk.map((m) => String(m.bdlId));
    const res = await sql`
      UPDATE players p
         SET external_ids = p.external_ids || jsonb_build_object('bdl_ncaaf', v.bdl),
             updated_at = now()
        FROM unnest(${ids}::int[], ${bdl}::text[]) AS v(id, bdl)
       WHERE p.id = v.id AND NOT (p.external_ids ? 'bdl_ncaaf')
      RETURNING p.id`;
    written += res.length;
    onBatch({ done: Math.min(i + batch, matches.length), total: matches.length, written });
  }
  return written;
}

export async function runXref(sql, { teamIds = null, apply = false } = {}) {
  const [identities, players] = await Promise.all([loadIdentities(sql, { teamIds }), loadPlayers(sql, { teamIds })]);
  const report = matchIdentities(identities, players);
  const written = await applyMatches(sql, report.matched, { dryRun: !apply });
  return { identities: identities.length, players: players.length, ...report, written };
}
