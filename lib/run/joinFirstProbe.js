// lib/run/joinFirstProbe.js - JOIN-FIRST, THE RUN (migration 162): is the model on, and is a six empty. Kept apart
// from lib/run/leagueSixes.js on purpose: that module reaches the round pool (and so the provider feed), and readers
// such as lib/leagues/results.js (the leagues tick) and the members module must not pull the feed in to ask this.

import { sql } from '../db.js';
import { makeProbe } from '../bracketGame/tables.js';
import { isFootballSport } from './footballScreens.js';

export const leagueSixesPresent = makeProbe(async () => {
  const [r] = await sql`SELECT to_regclass('public.run_league_sixes') IS NOT NULL AS ok`;
  return r?.ok === true;
});

/** Is the join-first Run on for this sport here? `override` (tests) wins. Football only; the MLB Run is untouched. */
export async function joinFirstOn(sport, override) {
  if (!isFootballSport(sport)) return false;
  return typeof override === 'boolean' ? override : leagueSixesPresent();
}

/** PURE. A six with no player in it (the opt-in row, a cleared six) is no six. */
export const isEmptySix = (lineup) => !Object.values(lineup ?? {}).some((p) => p?.playerId != null);
