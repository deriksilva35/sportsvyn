// lib/run/lineupView.js - how a Run board row reaches an entry's lineup. PURE.
//
// The lineup itself is the Live screen's (cfpLive -> liveRowsFrom, which masks another reader's
// slot until that player's club kicks off). This file only holds the LINKS and the round param:
//
//   roundFromParam(columns, raw)       a ?round= that names one of the board's columns, else null
//   entryFromParam(raw)                a ?entry= user id, else null
//   lineupHref({ base, entry, round, league })   the Live screen, one entry open, that round
//   boardRoundHref({ base, round, league })      the board with a round column picked
//   roundKeyOf(contest, sport)         the round key a contest fills (the board column's key)

import { runSport } from './sports.js';

/** The ?round= value when it is one of `columns` ([{ round }]); anything else is no choice. */
export function roundFromParam(columns = [], raw = null) {
  const r = Array.isArray(raw) ? raw[0] : raw;
  if (r == null || r === '') return null;
  return (columns ?? []).some((c) => c.round === String(r)) ? String(r) : null;
}

/** A positive integer id from a query value, else null. */
export function entryFromParam(raw = null) {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return /^\d{1,12}$/.test(String(v ?? '')) ? Number(v) : null;
}

const qs = (o) => {
  const p = Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};

/** The Live screen with that entry's lineup open, for that round (and the league kept). */
export function lineupHref({ base = '/run/cfp', entry = null, round = null, league = null } = {}) {
  return `${base}/live${qs({ league, entry, round })}${entry != null ? `#e-${entry}` : ''}`;
}

/** The board, with a round column picked (and the league kept). */
export function boardRoundHref({ base = '/run/cfp', round = null, league = null } = {}) {
  return `${base}/board${qs({ league, round })}`;
}

/** The round a contest fills: its week (real) or meta.roundIndex (a preview round), as the registry's round key. */
export function roundKeyOf(contest, sport = 'cfb') {
  const spec = runSport(sport);
  const idx = Number(contest?.week ?? contest?.meta?.roundIndex);
  return spec.rounds[idx - 1] ?? contest?.meta?.round ?? null;
}
