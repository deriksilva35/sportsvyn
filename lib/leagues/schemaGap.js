// lib/leagues/schemaGap.js - "migration 158 is not on this database yet". PURE.
//
// The deploy lands at merge; migration 158 (league_invites, player_leagues.run_back_of)
// arrives later through an Approvals card. Until then every read of either tolerates the
// gap (no cards, no run-back card) and every write refuses with a plain sentence, so a page
// never 500s over it. This is the ONE classifier: Postgres undefined_table (42P01) and
// undefined_column (42703), by code or by the message Neon's HTTP driver carries.

export const GAP_REFUSAL = 'Not available yet - try again soon';

/**
 * @returns {boolean} the error is a missing league_invites table or run_back_of column.
 * NARROW ON PURPOSE: a gap is "undefined_table / undefined_column (42P01 / 42703) NAMING league_invites or
 * run_back_of". Any other missing column is a bug in a query and must surface, not read as "no cards".
 */
export function isSchemaGap(err) {
  if (!err) return false;
  const code = String(err.code ?? err.sourceError?.code ?? '');
  const m = String(err.message ?? err);
  const named = /league_invites|run_back_of/.test(m);
  if ((code === '42P01' || code === '42703') && named) return true;
  return /relation "league_invites" does not exist|column ("?[\w.]*run_back_of"?) does not exist/i.test(m);
}

/** Run a read; a schema gap yields `fallback`, anything else still throws. */
export async function tolerateGap(fn, fallback) {
  try { return await fn(); } catch (e) { if (isSchemaGap(e)) return fallback; throw e; }
}

/** Run a write; a schema gap yields the plain refusal, anything else still throws. */
export async function refuseOnGap(fn) {
  try { return await fn(); } catch (e) { if (isSchemaGap(e)) return { ok: false, reason: GAP_REFUSAL, code: 'not_ready' }; throw e; }
}
