// app/run/cfp/contests.js - JOIN-FIRST, THE RUN: one read of "which contests is this reader in this round, and which
// one is this page about", for Your six, the picker and the player card. Server only (not an action).
//
// Without migration 162 (lib/run/leagueSixes.js joinFirstOn) it answers { on: false } and every page is today's.

import { previewSetOf } from '@/lib/run/previewSet';
import { leaguesForBoard } from '@/lib/leagues/boardScope';
import { isCrew } from '@/lib/leagues/scope';
import { joinFirstOn, inSportsvyn, myLeagueEntries } from '@/lib/run/leagueSixes';
import { leagueParam, pickContest } from '@/lib/run/contestView';
import { sql } from '@/lib/db';

const log = (what) => (e) => { console.error(`[run contests] ${what}`, e?.message); return null; };

export async function runContests(uid, contest, sport, askedRaw, known = null) {
  const leagues = known ?? await leaguesForBoard(uid, 'run', sport);
  const list = leagues.map((l) => ({ id: Number(l.id), name: l.name, crew: isCrew(l) }));
  const on = await joinFirstOn(sport).catch(log('probe')) === true;
  if (!on || uid == null || !contest) return { on, leagues, list, sv: false, mine: new Map(), pick: null, entered: [], leagueId: null, linked: null };
  const [sv, mine] = await Promise.all([inSportsvyn(uid, contest).catch(log('sportsvyn')), myLeagueEntries(uid, contest).catch(log('mine'))]);
  const m = mine ?? new Map();
  const pick = pickContest({ sv: sv === true, leagues, mine: m, asked: leagueParam(askedRaw) });
  const entered = [
    ...(sv ? [{ key: 'sportsvyn', id: null, name: 'Sportsvyn contest', crew: false }] : []),
    ...leagues.filter((l) => m.has(Number(l.id))).map((l) => ({ key: `league-${l.id}`, id: Number(l.id), name: l.name, crew: isCrew(l), linked: m.get(Number(l.id)).linked })),
  ];
  const leagueId = pick?.kind === 'league' ? pick.leagueId : null;
  return { on, leagues, list, sv: sv === true, mine: m, pick, entered, leagueId, linked: leagueId != null ? m.get(leagueId)?.linked ?? null : null };
}

/**
 * THE FIRST-SIX CREW SHEET (Derik, 8 Dec): the reader's crews that have never had this Run this season, shown
 * once their FIRST Sportsvyn six of the season has a player in it (no Sportsvyn six with a player in any other round).
 */
export async function crewAsk(uid, contest, sport, c) {
  if (!c?.on || !c.sv || c.pick?.kind !== 'sportsvyn') return [];
  const crews = c.leagues.filter((l) => isCrew(l) && !c.mine.has(Number(l.id)));
  if (!crews.length) return [];
  const [r] = await sql`
    SELECT
      EXISTS (SELECT 1 FROM contest_entries e WHERE e.contest_id = ${contest.id} AND e.user_id = ${Number(uid)}
                AND EXISTS (SELECT 1 FROM jsonb_each(e.lineup) x WHERE x.value ? 'playerId')) AS has_now,
      EXISTS (SELECT 1 FROM contest_entries e JOIN contests k ON k.id = e.contest_id
               WHERE e.user_id = ${Number(uid)} AND k.game_type = 'run' AND k.sport = ${sport} AND k.season_year = ${contest.season_year}
                 AND k.id <> ${contest.id} AND COALESCE((k.meta->>'preview')::boolean, false) = ${contest.meta?.preview === true}
                 AND COALESCE(k.meta->>'preview_set', '') = ${previewSetOf(contest)}
                 AND EXISTS (SELECT 1 FROM jsonb_each(e.lineup) x WHERE x.value ? 'playerId')) AS had_before`.catch(log('crew ask')) ?? [];
  if (!r?.has_now || r.had_before) return [];
  const ever = new Set((await sql`
    SELECT DISTINCT s.league_id FROM run_league_sixes s JOIN contests k ON k.id = s.contest_id
     WHERE s.user_id = ${Number(uid)} AND k.game_type = 'run' AND k.sport = ${sport} AND k.season_year = ${contest.season_year}`
    .catch(log('crew rows')) ?? []).map((x) => Number(x.league_id)));
  return crews.filter((l) => !ever.has(Number(l.id))).map((l) => ({ id: Number(l.id), name: l.name }));
}
