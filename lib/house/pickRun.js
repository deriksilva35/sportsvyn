// lib/house/pickRun.js - the house's nine. PURE.
//
// THE EXISTING POLICIES, on a ninth of a bigger roster. The Chalk takes the
// best PPG, The Gut a weighted random from the top tier, The Homer its own
// where the round has them. THE FADE HAS NO ROW - ruling R1 again: there is
// no line on an individual player, so it has nothing to be contrarian about.
//
// IT PLAYS BY THE SAME RULES. refuseReason() gates every candidate, so no
// persona exceeds three from a club, picks a bye club in round 1, re-uses a
// burned player or picks from a club that has started.
//
// A SHORT LEAGUE IS WHAT IT IS FOR. The relay's own words - "house personas
// fill a short league" - so these three are the difference between a
// two-player league and a board worth looking at.

import { refuseReason } from '../run/rules.js';
import { runSport } from '../run/sports.js';
import { HOMER_TEAMS } from './personas.js';

// THE SPORT RIDES ON ctx.sport ('mlb' when absent, so every baseball caller is
// unchanged). The slots, who may fill one (football's FLEX = RB/WR/TE) and the
// rules the candidates are gated by all come from the registry entry.
const specOf = (ctx) => runSport(ctx?.sport ?? 'mlb');

function candidates(lineup, slot, pool, ctx) {
  const spec = specOf(ctx);
  return (pool ?? [])
    .filter((p) => spec.eligible(slot, p))
    .filter((p) => refuseReason(lineup, slot, p, ctx) == null)
    .sort((a, b) => (b.ppg ?? -Infinity) - (a.ppg ?? -Infinity) || String(a.name).localeCompare(String(b.name)));
}

// ctx.initial is a lineup ALREADY FILED ({ slot: pick }): those slots are kept as they are and the
// candidates for the rest are gated against them (the burn, the bye, "already on the roster"). It is
// how the house tops up an entry filed before a slot existed - flex2, 1 Dec - without touching a pick.
function fill(pool, ctx, choose) {
  const lineup = { ...(ctx?.initial ?? {}) };
  for (const slot of specOf(ctx).slots) {
    if (lineup[slot]) continue;
    const c = candidates(lineup, slot, pool, ctx);
    if (!c.length) continue;   // no legal candidate leaves the slot open, and a DNF
    const p = choose(c, slot);
    if (p) {
      lineup[slot] = {
        playerId: String(p.playerId), teamId: Number(p.teamId),
        kind: p.kind, name: p.short ?? p.name, team: p.team ?? null,
        ...(p.position && (ctx?.sport ?? 'mlb') !== 'mlb' ? { position: p.position } : {}),
      };
    }
  }
  return lineup;
}

/** THE CHALK. Highest PPG at every slot, inside the burn and the club cap. */
export function chalkRun(pool, ctx) { return fill(pool, ctx, (c) => c[0]); }

/** THE GUT. Weighted random over the top tier - its shape on every game. */
export function gutRun(pool, ctx, rng = Math.random) {
  return fill(pool, ctx, (c) => {
    const tier = c.slice(0, Math.max(1, Math.ceil(c.length / 3)));
    return tier[Math.floor(rng() * tier.length)] ?? tier[0];
  });
}

/**
 * THE HOMER. Its own where the round has them, the chalk elsewhere.
 * HOMER_TEAMS is a gridiron set, so most Octobers it has nobody and is all
 * chalk - which is the honest reading of its rule in a sport its teams do not
 * play in, and what its method line already says.
 */
export function homerRun(pool, ctx, teams = ['mlb', 'nfl'].includes(ctx?.sport ?? 'mlb') ? HOMER_TEAMS : []) {
  // COLLEGE FOOTBALL HAS NO HOMER LIST: HOMER_TEAMS are NFL abbreviations (and
  // 'BUF' is also a Mid-American club), so on a CFP board the Homer is all chalk.
  // On an NFL playoff board they ARE its clubs: it takes KC, GB, DAL, BUF first.
  const own = new Set(teams);
  return fill(pool, ctx, (c) => c.find((p) => own.has(p.team)) ?? c[0]);
}

export const RUN_PICKERS = Object.freeze({ chalk: chalkRun, gut: gutRun, homer: homerRun });

export function pickRun(personaKey, pool, ctx, rng) {
  const f = RUN_PICKERS[personaKey];
  if (!f) return null;
  return personaKey === 'gut' ? f(pool, ctx, rng) : f(pool, ctx);
}
