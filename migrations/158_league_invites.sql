-- 158_league_invites.sql - RUN IT BACK and NUDGE (league types, part 2; ruling of 5 Dec).
--
-- player_leagues.run_back_of: the league this one re-runs (NULL for every league made any
-- other way). ON DELETE SET NULL: deleting the old league never takes the new one with it.
--
-- league_invites: in-app cards only, nothing is emailed or pushed and nobody is added by a row
-- here. One row per (league, member, kind):
--   'run_back'  league_id = the NEW league the member is invited to; game_type/sport = its game;
--               expires_at = that game's lock time (past it the card is gone).
--   'nudge'     league_id = the CREW; game_type/sport = the game the member has not played;
--               a re-nudge after 24h UPDATES the row (status back to 'sent', updated_at = now)
--               because the UNIQUE (league_id, user_id, kind) keeps it to one row.
-- status: sent -> joined | declined | expired (expired may also be inferred from expires_at).
-- invited_by is who sent it (the owner for run_back, the nudging member for nudge).
--
-- The app reads both before this is applied (undefined_table / undefined_column degrade to
-- "no cards, no run-back card"; writes refuse with a plain sentence), so the deploy works
-- whether or not this has run.
--
-- Idempotent: IF NOT EXISTS, and the CHECKs / UNIQUE are created inside the CREATE TABLE.
--
-- UNDO: DROP TABLE IF EXISTS league_invites;
--       ALTER TABLE player_leagues DROP COLUMN IF EXISTS run_back_of;

ALTER TABLE player_leagues
  ADD COLUMN IF NOT EXISTS run_back_of integer REFERENCES player_leagues(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS league_invites (
  id          serial PRIMARY KEY,
  league_id   integer NOT NULL REFERENCES player_leagues(id) ON DELETE CASCADE,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('run_back', 'nudge')),
  status      text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'joined', 'declined', 'expired')),
  invited_by  integer REFERENCES users(id) ON DELETE SET NULL,
  game_type   text,
  sport       text,
  expires_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (league_id, user_id, kind)
);

CREATE INDEX IF NOT EXISTS league_invites_user_idx ON league_invites (user_id, status);
