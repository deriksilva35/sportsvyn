// lib/footballdb/namesakeOverrides.js - fri-12: the hand table read BEFORE the matcher.
//
// fri-11 made a same-name tie that team-season context cannot break SKIP the
// row: nothing minted, nothing attached. Some of those skips have a known
// answer a human checked (Ricky Williams of the 2000 Saints is 3486, not the
// Colts' 8889). namesakeOverrides.json holds those answers, keyed
// { season, team, name }, and this module applies them.
//
// AN OVERRIDE IS NEVER A GUESS. An entry whose id is not an nfl_players row
// of this row's name, or whose stored position does not fit the slot the row
// infers, THROWS: the run stops (and on --apply the season rolls back) rather
// than attach a season to the wrong man. No entry -> null, and the row goes
// to the matcher exactly as before.
//
// KEYED ON bdl_player_id, NOT nfl_players.id: the id differs between PROD and
// DEV (CI runs this importer on DEV), the BDL id does not. A stored position
// that is UNKNOWN (UNK, '-', empty: DEV carries many) cannot contradict the
// row, so it does not throw; a KNOWN position that does not fit always does.

import { readFileSync } from 'node:fs';
import { normalizeName } from '../gridiron/nameMatch.js';

const keyOf = (season, team, name) => `${Number(season)}|${String(team).trim().toUpperCase()}|${normalizeName(name)}`;

// The inferred slot (lib/daily/inferPosition.js: QB/RB/WR/TE/PK) -> the stored
// nfl_players positions a real player in that slot can carry. Receiving-only
// rows infer as WR whether WR or TE (identity.js "THE HONEST LIMIT"), so WR and
// TE fit each other.
const FITS = {
  QB: ['QB'],
  RB: ['RB', 'FB', 'HB'],
  WR: ['WR', 'TE'],
  TE: ['TE', 'WR'],
  PK: ['PK', 'K'],
};
const UNKNOWN = new Set(['', '-', 'UNK']);
export function positionFits(slot, stored) {
  const p = String(stored ?? '').trim().toUpperCase();
  if (UNKNOWN.has(p)) return true;
  return (FITS[slot] ?? [slot]).includes(p);
}

/** entries -> Map(key -> entry). A duplicated key is an error. */
export function buildOverrideIndex(entries = []) {
  const idx = new Map();
  for (const e of entries) {
    if (!Number.isInteger(e.bdlPlayerId)) throw new Error(`namesake override ${JSON.stringify(e)}: bdlPlayerId must be an integer`);
    const k = keyOf(e.season, e.team, e.name);
    if (idx.has(k)) throw new Error(`namesake override duplicated: ${e.season} ${e.team} ${e.name}`);
    idx.set(k, e);
  }
  return idx;
}

export function loadOverrides(file = new URL('./namesakeOverrides.json', import.meta.url)) {
  return buildOverrideIndex(JSON.parse(readFileSync(file, 'utf8')).entries);
}

/**
 * PURE. The override for one row, checked, or null.
 * @param idx            buildOverrideIndex() result
 * @param row            { year, team (canonical team_key), rawName, slot (inferred position) }
 * @param candidateIndex loadCandidateIndex(): normalized_name -> [{ id, position, bdlPlayerId }]
 * @returns {{ nflPlayerId: number, position: string } | null}
 * @throws when no nfl_players row of this name carries the entry's BDL id, or its known position does not fit
 */
export function overrideFor(idx, { year, team, rawName, slot }, candidateIndex) {
  const e = idx.get(keyOf(year, team, rawName));
  if (!e) return null;
  const hits = (candidateIndex.get(normalizeName(rawName)) ?? []).filter((x) => x.bdlPlayerId === e.bdlPlayerId);
  if (hits.length !== 1) {
    throw new Error(`namesake override ${year} ${team} ${rawName} -> BDL ${e.bdlPlayerId}: ${hits.length} nfl_players rows of that name carry this BDL id (need exactly 1)`);
  }
  const c = hits[0];
  if (!positionFits(slot, c.position)) {
    throw new Error(`namesake override ${year} ${team} ${rawName} -> BDL ${e.bdlPlayerId}: stored position ${c.position} does not fit the row's ${slot} slot`);
  }
  return { nflPlayerId: c.id, position: c.position };
}
