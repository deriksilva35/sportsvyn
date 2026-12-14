-- 162_run_league_sixes.sql - JOIN-FIRST, THE RUN: ONE SIX PER CONTEST PER ROUND (Derik, 8 Dec).
--
-- THE RULE. A six counts only in the contests its owner put it in. contest_entries stays THE SPORTSVYN SIX
-- (one row per round per user, as today: settle, the house, alerts and the other games read it unchanged).
-- A LEAGUE's six for a round is a run_league_sixes row (round contest, user, league):
--   linked = true    a POINTER: this league plays the round with the user's Sportsvyn six (lineup unused, '{}');
--                    an edit to the Sportsvyn six is the league's edit, and it shares the Sportsvyn burn.
--   linked = false   the league's own six in `lineup`; settle scores it into score / meta.run here; its burn is
--                    the players this league's own six used in earlier rounds (a linked round counts with that
--                    round's Sportsvyn six, which is settled and frozen).
--   left_at          set when the member took this league out of the round (Manage contests); a left row is
--                    not entered, and is not carried into the next round.
-- No row = not in that league's contest this round. Crews too: nothing is automatic.
--
-- NO BACKFILL (Derik + architect, 8 Dec): an existing six is a Sportsvyn six, which is correct under join-first.
-- Deleting a league or a user removes its rows (ON DELETE CASCADE); a Run preview wipe removes them with
-- their round (scripts/run-preview-wipe.mjs walks every FK to contests).
--
-- undo: DROP TABLE IF EXISTS run_league_sixes;

CREATE TABLE IF NOT EXISTS run_league_sixes (
  id           serial PRIMARY KEY,
  contest_id   integer NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  league_id    integer NOT NULL REFERENCES player_leagues(id) ON DELETE CASCADE,
  linked       boolean NOT NULL,
  lineup       jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_at timestamptz,
  score        numeric,
  meta         jsonb NOT NULL DEFAULT '{}'::jsonb,
  left_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contest_id, user_id, league_id)
);

CREATE INDEX IF NOT EXISTS run_league_sixes_board_idx ON run_league_sixes (league_id, contest_id);
CREATE INDEX IF NOT EXISTS run_league_sixes_user_idx ON run_league_sixes (user_id, league_id);
