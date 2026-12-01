// lib/run/create.js - one contest per round, opened by the same job that
// settles the one before it.
//
// FOUR CONTESTS A POSTSEASON, keyed (game_type 'run', sport 'mlb', week 1-4).
// The spine's idx_contests_week already makes that unique, so "one Run
// contest per round" is a database fact and nothing new was needed - and
// migration 112 (October's) already widened the shape constraint that would
// otherwise have been in the way.
//
// THE BOARD IS FROZEN AT OPEN: the round's series, the clubs alive in it, and
// the probables. The 067 law - a lineup published after the round opened does
// not change who was pickable when somebody picked.
//
// ROUND 1 OPENS WITH THE MONDAY IMPORT. Every later round opens THE MORNING
// AFTER its predecessor's last series is decided, which is a fact about games
// and not about the calendar - so the opener is driven by the settle, not by
// a cron reading a date.

import { sql } from '../db.js';
import { seriesFor } from '../mlb/series.js';
import { weekOf } from './rules.js';
import { runSport } from './sports.js';
import { probablesByMatch, pickByKickoff } from '../mlb/probables.js';
import { instantsOf } from '../util/scoresOf.js';
import { isPlaceholderKickoff } from '../mlb/kickoffTbd.js';

/**
 * PURE. The round's series -> the board a card reads.
 *
 * BYES ARE A ROUND-1 FACT AND ARE CARRIED EXPLICITLY. In the Wild Card round
 * the 1 and 2 seeds are not playing, so they are on the board (the mock draws
 * them, dimmed) with bye: true. In every later round every club on the board
 * is playing and the flag is false - the reader never has to ask which rule
 * is in force.
 */
export function boardFor({ round, series = [], byeClubs = [], seeds = new Map(), probablesByKey = new Map(), sport = 'mlb' }) {
  const clubs = [];
  const matchIds = [];
  for (const s of series) {
    for (const g of s.games) matchIds.push(g.id);
    for (const t of s.teams) {
      const other = s.teams.find((x) => x.id !== t.id);
      clubs.push({
        teamId: t.id, abbr: t.abbreviation, name: t.name,
        colors: t.colors ?? null, bye: false,
        // THE SEED IS ON EVERY CLUB, not just the ones on a bye. The mock's
        // grid prints "3 · vs 6" under a playing club and "1" under a waiting
        // one; carrying it only for byes left the playing half with a blank
        // where the number goes.
        seed: seeds.get(String(t.id)) ?? null,
        opponent: other?.abbreviation ?? null,
        bestOf: s.bestOf, seriesKey: s.key,
      });
    }
  }
  for (const b of byeClubs) {
    clubs.push({ teamId: b.teamId, abbr: b.abbr, name: b.name, colors: b.colors ?? null,
      bye: true, opponent: null, bestOf: null, seriesKey: null, seed: b.seed ?? null });
  }
  // instantsOf, AND THIS ONE WAS A LIVE HAZARD. new Date(null).getTime() is 0 -
  // the epoch - so a game with no kickoff became the EARLIEST one, and this
  // value is the round's first pitch: the whole round would have locked on
  // 1 Jan 1970. Same rule as a score list, wearing a date.
  // A TBD FIRST PITCH (midnight-ET placeholder, lib/mlb/kickoffTbd.js) IS NOT
  // A LOCK TIME (tue-10). It would lock the round hours early; and dropping it
  // while a real time on a LATER day stands would lock it late. So if the
  // round's earliest day holds a TBD game, there is no first pitch yet - the
  // create refuses ('no-first-pitch') and the next advance run retries.
  const all = instantsOf(series.flatMap((s) => s.games.map((g) => g.kickoffAt)));
  const dayOf = (k) => new Date(new Date(k).getTime() - 4 * 3_600_000).toISOString().slice(0, 10);
  const firstDay = all.map(dayOf).sort()[0];
  const tbdFirstDay = all.some((k) => isPlaceholderKickoff(k) && dayOf(k) === firstDay);
  const first = tbdFirstDay ? undefined
    : all.filter((k) => !isPlaceholderKickoff(k)).sort((a, b) => a - b)[0];
  // THE BOARD IS AN ARRAY, because contests.board is an array for every other
  // game in this product - the Weekly's players, Pick'em's games, October's
  // games - and at least one existing query calls jsonb_array_length on it
  // without asking which game it belongs to. The Run storing an object there
  // broke that query the first time a Run contest existed, which is a
  // cross-game collision in a shared column and not The Run's business to
  // introduce. Everything that is not a club goes in `meta`.
  return {
    clubs: clubs.sort((a, b) => Number(a.bye) - Number(b.bye) || String(a.abbr).localeCompare(String(b.abbr))),
    meta: {
      round,
      label: runSport(sport).roundLabel[round],
      matchIds: [...new Set(matchIds)],
      firstPitch: first == null ? null : new Date(first).toISOString(),
      probables: Object.fromEntries([...probablesByKey].map(([k, v]) => [k, v])),
      seriesCount: series.length,
    },
  };
}

/**
 * The seeds, keyed by team id. Empty when standings are not in yet.
 * Baseball: 1-6 per league (twelve clubs). The CFP: 1-12, written by the
 * bracket stager into team_records.playoff_seed for the cfb league.
 */
export async function seedsFor(season, { sport = 'mlb' } = {}) {
  const spec = runSport(sport);
  const rows = await sql`
    SELECT tr.team_id, tr.playoff_seed AS seed, t.abbreviation, COALESCE(t.short_name, t.name) AS name,
           t.color_primary AS c1, t.color_secondary AS c2
      FROM team_records tr
      JOIN leagues l ON l.id = tr.league_id AND l.slug = ${spec.league}
      JOIN teams t ON t.id = tr.team_id
     WHERE tr.season = ${season} AND tr.season_type = 'regular'
       AND tr.playoff_seed BETWEEN 1 AND ${spec.seedMax}`.catch(() => []);
  return rows.map((r) => ({
    teamId: r.team_id, abbr: r.abbreviation, name: r.name, seed: Number(r.seed),
    colors: r.c1 && r.c2 ? { primary: r.c1, secondary: r.c2 } : null,
  }));
}

/** The clubs on a round-1 bye: MLB's 1 and 2 seeds, the CFP's 1-4. */
export async function byeClubsFor(season, { sport = 'mlb' } = {}) {
  const spec = runSport(sport);
  const bye = new Set(spec.byeSeeds[spec.rounds[0]] ?? []);
  return (await seedsFor(season, { sport })).filter((s) => bye.has(s.seed));
}

/** The round's series for any sport: lib/mlb/series.js with the sport's league and best-of. */
export async function runSeriesFor(round, season, { sport = 'mlb' } = {}) {
  const { seriesFor } = await import('../mlb/series.js');
  if (sport === 'mlb') return seriesFor(round, season);
  const spec = runSport(sport);
  return seriesFor(round, season, { league: spec.league, bestOf: spec.bestOf, stageLabel: spec.stageLabel });
}

/**
 * Create a round's contest if its series exist and it is not already there.
 *
 * A ROUND IS ONLY WORTH OPENING WHOLE. Half a Division field means the Wild
 * Card is still being played, and a board that gains clubs after people have
 * set their nine is a board they did not agree to.
 */
export async function ensureRunRound({ round, season, sport = 'mlb', now = new Date(), fileHouse = true } = {}) {
  const spec = runSport(sport);
  const week = weekOf(round, sport);
  if (!week) return { created: false, reason: 'not-a-round' };
  const existing = await sql`
    SELECT id FROM contests
     WHERE game_type = 'run' AND sport = ${sport} AND season_year = ${season} AND week = ${week}`;
  if (existing.length) return { id: existing[0].id, created: false, reason: 'exists' };

  const series = sport === 'mlb' ? await seriesFor(round, season) : await runSeriesFor(round, season, { sport });
  if (!series.length) return { created: false, reason: 'no-series-yet' };
  const want = spec.gamesInRound[round];
  if (series.length !== want) {
    return { created: false, reason: 'round-incomplete', have: series.length, want };
  }

  const allSeeds = await seedsFor(season, { sport });
  const seeds = new Map(allSeeds.map((s) => [String(s.teamId), s.seed]));
  // BYES: MLB's 1-2 seeds in the Wild Card, the CFP's 1-4 in the first round.
  // A bye seed that is somehow ON the round's board (a bad seed list) is not
  // drawn twice.
  const byeSeeds = new Set(spec.byeSeeds[round] ?? []);
  const playing = new Set(series.flatMap((s) => s.teams.map((t) => String(t.id))));
  const byeClubs = allSeeds.filter((s) => byeSeeds.has(s.seed) && !playing.has(String(s.teamId)));
  let probables = new Map();
  if (sport === 'mlb') {
    const days = [...new Set(series.flatMap((s) => s.games.map((g) => new Date(g.kickoffAt).toISOString().slice(0, 10))))];
    for (const d of days) {
      const byKey = await probablesByMatch(d).catch(() => new Map());
      for (const [k, v] of byKey) probables.set(k, pickByKickoff(v, null)?.probables ?? v[0]?.probables ?? null);
    }
  }
  const { clubs, meta } = boardFor({ round, series, byeClubs, seeds, probablesByKey: probables, sport });
  if (!meta.firstPitch) return { created: false, reason: 'no-first-pitch' };
  const board = clubs;

  const r = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, meta)
    VALUES ('run', ${sport}, ${season}, ${week}, ${JSON.stringify(board)}::jsonb,
            ${new Date(now).toISOString()}, ${meta.firstPitch},
            ${new Date(new Date(meta.firstPitch).getTime() + spec.settleDays * 24 * 3_600_000).toISOString()},
            ${JSON.stringify({ ...meta, clubs: board.length,
    alive: board.filter((c) => !c.bye).length, byes: byeClubs.length })}::jsonb)
    ON CONFLICT DO NOTHING
    RETURNING id`;
  if (!r.length) {
    const again = await sql`
      SELECT id FROM contests WHERE game_type = 'run' AND sport = ${sport}
        AND season_year = ${season} AND week = ${week}`;
    return { id: again[0]?.id, created: false, reason: 'raced' };
  }
  // THE HOUSE FILES AT ROUND OPEN, on the one pass that created the round -
  // October's rule (lib/october/create.js). Imported dynamically so a pass
  // that creates nothing never loads the house, awaited so the pool it warms
  // is cached before the pass returns, and caught: a house that cannot file is
  // missing rows on a board, never a missing round.
  let house = null;
  // FOOTBALL HAS NO HOUSE YET (spec.houseFiles): the pickers are baseball-shaped.
  if (fileHouse && spec.houseFiles) {
    const row = (await sql`
      SELECT id, sport, season_year, week, puzzle_date, board, meta, opens_at, locks_at, settled
        FROM contests WHERE id = ${r[0].id}`)[0];
    house = await (async () => (await import('../house/run.js')).fileRunRound(row, { now }))()
      .catch((e) => ({ error: String(e?.message ?? e).slice(0, 120) }));
  }
  return { id: r[0].id, created: true, round, week,
    clubs: board.length, alive: board.filter((c) => !c.bye).length,
    locksAt: meta.firstPitch, house };
}

/**
 * Open every round that is ready. The postseason import calls this, and so
 * does the settle - which is what makes "the morning after the last series is
 * decided" true without anybody scheduling it.
 */
export async function ensureRunRounds(season, { now = new Date(), sport = 'mlb' } = {}) {
  const out = [];
  for (const round of runSport(sport).rounds) {
    out.push({ round, sport, ...await ensureRunRound({ round, season, sport, now }) });
  }
  return out;
}

/**
 * The round a reader is looking at.
 *
 * A DATE-KEYED PREVIEW ROUND SORTS BY ITS DAY, a real one by its week, and a
 * preview round for TODAY beats everything - the same rule October's day
 * reader follows and for the same reason: with four preview rounds open at
 * once, "unsettled, highest week" would hand a reader Sunday's on Thursday,
 * and every preview round has a NULL week anyway.
 */
// SPORT IS REQUIRED IN SPIRIT (defaulted to 'mlb' for the old callers): the CFP
// and the NFL playoffs overlap in January, so "the current round" means
// nothing without one.
export async function currentRunRound({ now = new Date(), sport = 'mlb' } = {}) {
  const iso = new Date(now).toISOString();
  const [c] = await sql`
    SELECT id, sport, season_year, week, puzzle_date, board, meta, opens_at, locks_at, settled, settled_at
      FROM contests
     WHERE game_type = 'run' AND sport = ${sport} AND opens_at <= ${iso}
     ORDER BY CASE
                -- A FOOTBALL PREVIEW ROUND SPANS DAYS (Thu-Mon), keyed by its first. Until it settles
                -- (or its settles_at cutoff passes) it is still the round being played, so the next
                -- preview round must not take the screens on Friday while Sunday is still to come.
                WHEN sport <> 'mlb' AND COALESCE((meta->>'preview')::boolean, false) AND NOT settled
                     AND puzzle_date < (${iso}::timestamptz AT TIME ZONE 'America/New_York')::date
                     AND settles_at > ${iso}::timestamptz THEN 0
                WHEN puzzle_date = (${iso}::timestamptz AT TIME ZONE 'America/New_York')::date THEN 0
                WHEN puzzle_date >  (${iso}::timestamptz AT TIME ZONE 'America/New_York')::date THEN 1
                WHEN puzzle_date IS NULL AND NOT settled THEN 2
                ELSE 3
              END ASC,
              CASE WHEN puzzle_date > (${iso}::timestamptz AT TIME ZONE 'America/New_York')::date
                   THEN puzzle_date END ASC NULLS LAST,
              week DESC NULLS LAST,
              puzzle_date DESC NULLS LAST
     LIMIT 1`;
  return c ?? null;
}

/** Which rounds have settled, for the four pips. */
export async function settledRounds(season, { sport = 'mlb' } = {}) {
  const rows = await sql`
    SELECT week FROM contests
     WHERE game_type = 'run' AND sport = ${sport} AND season_year = ${season} AND settled
     ORDER BY week`;
  const rounds = runSport(sport).rounds;
  return rows.map((r) => rounds[Number(r.week) - 1]).filter(Boolean);
}
