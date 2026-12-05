-- 157_league_scope.sql - LEAGUE vs CREW (league types, part 1; ruling of 5 Dec).
--
-- player_leagues.scope: 'league' = one game, shown only on the boards of its own games
-- (player_league_games rows); 'crew' = every game, shown on every board, ranking on
-- each board only the members who have an entry in that game. Every existing league
-- stays 'league' except those that play The Daily, which are the crews (ids 1-8 on PROD).
--
-- The app reads the column as to_jsonb(l)->>'scope' and resolves NULL from the games
-- (lib/leagues/scope.js), so the deploy works whether or not this has been applied.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, the check guarded by duplicate_object, and the
-- backfill is a plain UPDATE that only ever sets 'crew' on Daily leagues.
--
-- UNDO: ALTER TABLE player_leagues DROP CONSTRAINT IF EXISTS player_leagues_scope_check;
--       ALTER TABLE player_leagues DROP COLUMN IF EXISTS scope;

ALTER TABLE player_leagues
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'league';

DO $$ BEGIN
  ALTER TABLE player_leagues ADD CONSTRAINT player_leagues_scope_check CHECK (scope IN ('league', 'crew'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

UPDATE player_leagues SET scope = 'crew'
 WHERE id IN (SELECT league_id FROM player_league_games WHERE game_type = 'daily');
