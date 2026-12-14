-- 160_bracket_entries.sql - MANY BRACKETS PER PLAYER + LEAGUE BRACKET RULES (The Bracket, 7 Dec ruling).
--
-- WHY A SEPARATE TABLE. contest_entries is UNIQUE (contest_id, user_id) and about fifteen
-- `ON CONFLICT (contest_id, user_id)` sites in eleven other games depend on that key, so it is NOT
-- relaxed. A bracket player can hold up to FIVE brackets in one contest; each lives in bracket_entries
-- (named, unique per player per contest, case-insensitive; one of them PRIMARY).
--
-- THE MIRROR. contest_entries (contest, user) keeps a COPY of the player's PRIMARY bracket (lineup,
-- meta, submitted_at, and after settle score / max_score / ranks). The app writes it on every save,
-- set-primary and delete, so lib/featured.js, the /my pages and later prizes keep reading
-- contest_entries and see the primary. Only the primary will ever count for a prize.
--
-- league_bracket_settings: one row per (league, contest) the OWNER has changed - entries per member
-- (1-5), the scoring preset (standard | upset | seedxround | flat | custom; custom carries
-- round_points, one integer per round) and the tiebreak (title | total | none). No row = the defaults
-- (1 bracket each, standard, title). `league_id` points at player_leagues, the members' leagues.
-- league_bracket_entries: which of a member's brackets count in a league; no row = their primary.
--
-- BACKFILL: every contest_entries row of a contests.game_type = 'bracket' contest becomes that player's
-- bracket #1, named 'My bracket', primary. The app also adopts any such row it meets later (a save that
-- landed between the deploy and this migration), so the gap breaks nothing.
--
-- Idempotent: IF NOT EXISTS and ON CONFLICT DO NOTHING; runs in one transaction.
--
-- undo: DROP TABLE IF EXISTS league_bracket_entries; DROP TABLE IF EXISTS league_bracket_settings;
--       DROP TABLE IF EXISTS bracket_entries;   (contest_entries is untouched: it already holds each primary)

CREATE TABLE IF NOT EXISTS bracket_entries (
  id            serial PRIMARY KEY,
  contest_id    integer NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  user_id       integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  is_primary    boolean NOT NULL DEFAULT false,
  lineup        jsonb NOT NULL DEFAULT '{}'::jsonb,
  meta          jsonb NOT NULL DEFAULT '{}'::jsonb,
  score         numeric,
  max_score     numeric,
  ranks         jsonb,
  submitted_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS bracket_entries_name_uq
  ON bracket_entries (contest_id, user_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS bracket_entries_primary_uq
  ON bracket_entries (contest_id, user_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS bracket_entries_contest_idx
  ON bracket_entries (contest_id);

INSERT INTO bracket_entries (contest_id, user_id, name, is_primary, lineup, meta, score, max_score, ranks, submitted_at, created_at)
SELECT e.contest_id, e.user_id, 'My bracket', true, COALESCE(e.lineup, '{}'::jsonb), COALESCE(e.meta, '{}'::jsonb),
       e.score, e.max_score, e.ranks, e.submitted_at, e.created_at
  FROM contest_entries e
  JOIN contests c ON c.id = e.contest_id AND c.game_type = 'bracket'
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS league_bracket_settings (
  league_id      integer NOT NULL REFERENCES player_leagues(id) ON DELETE CASCADE,
  contest_id     integer NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  max_entries    smallint NOT NULL DEFAULT 1 CHECK (max_entries BETWEEN 1 AND 5),
  scoring_preset text NOT NULL DEFAULT 'standard' CHECK (scoring_preset IN ('standard', 'upset', 'seedxround', 'flat', 'custom')),
  round_points   integer[],
  tiebreak       text NOT NULL DEFAULT 'title' CHECK (tiebreak IN ('title', 'total', 'none')),
  updated_by     integer,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (league_id, contest_id)
);

CREATE TABLE IF NOT EXISTS league_bracket_entries (
  league_id   integer NOT NULL REFERENCES player_leagues(id) ON DELETE CASCADE,
  entry_id    integer NOT NULL REFERENCES bracket_entries(id) ON DELETE CASCADE,
  user_id     integer NOT NULL,
  contest_id  integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (league_id, entry_id)
);
CREATE INDEX IF NOT EXISTS league_bracket_entries_league_idx ON league_bracket_entries (league_id, contest_id);
