-- 161_bracket_placements.sql - JOIN-FIRST: A BRACKET COUNTS ONLY IN THE CONTESTS ITS OWNER PUT IT IN (Derik, 9 Dec).
--
-- THE RULE. The Sportsvyn contest is a contest you JOIN, like any league - never automatic. One table says
-- where each bracket plays: a bracket_placements row is (bracket, contest, league); league_id NULL is THE
-- SPORTSVYN CONTEST, a league id is that league's board. A board ranks only the brackets placed in it.
-- Caps are the app's (lib/bracketGame/placements.js, inside the player's advisory lock): the Sportsvyn
-- contest 5 per player, a league its owner's "brackets each" (league_bracket_settings.max_entries, default 1).
-- After the contest lock placements are frozen (the app refuses).
--
-- THE PRIMARY (is_primary) is the player's prize bracket IN THE SPORTSVYN CONTEST, so it is always one with a
-- Sportsvyn placement, and contest_entries mirrors it only while there is one (no Sportsvyn bracket = no
-- contest_entries row). The app keeps that; this file only makes it true for the rows that exist.
--
-- BACKFILL - NOTHING DISAPPEARS. Every board a bracket is on today still shows it:
--   1. any contest_entries row of a bracket contest with no bracket_entries row (a save made while the app ran
--      in its one-bracket mode, between a deploy and this file) becomes 'My bracket', primary - as 160 did;
--   2. a primary whose contest_entries copy is NEWER and different (the same gap, for a player who already had
--      bracket rows) takes that copy's picks, so no save made in the gap is lost;
--   3. EVERY bracket -> a Sportsvyn placement (today the Sportsvyn board holds every bracket);
--   4. every league that plays The Bracket (a crew, or a league with (bracket, cfb) or (run, cfb) - the alias
--      in lib/leagues/scope.js) -> for each member who is not the house: the brackets they chose for it
--      (league_bracket_entries), else their primary; at most that league's cap, primary first then oldest -
--      exactly selectLeagueEntries() before this change.
-- league_bracket_entries is LEFT IN PLACE, unused from here on: the shared ci branch runs other PRs' tests
-- against code that still reads it until this merges. A later migration may drop it.
--
-- NEEDS 160 (bracket_entries). Idempotent: IF NOT EXISTS, ON CONFLICT DO NOTHING; one transaction.
--
-- undo: DROP TABLE IF EXISTS bracket_placements;   (steps 1-2 only wrote what the mirror already held)

CREATE TABLE IF NOT EXISTS bracket_placements (
  id          serial PRIMARY KEY,
  entry_id    integer NOT NULL REFERENCES bracket_entries(id) ON DELETE CASCADE,
  contest_id  integer NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  league_id   integer REFERENCES player_leagues(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- one placement per (bracket, contest): the Sportsvyn contest (NULL) and each league
CREATE UNIQUE INDEX IF NOT EXISTS bracket_placements_sportsvyn_uq ON bracket_placements (entry_id) WHERE league_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bracket_placements_league_uq ON bracket_placements (entry_id, league_id) WHERE league_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bracket_placements_board_idx ON bracket_placements (contest_id, league_id);
CREATE INDEX IF NOT EXISTS bracket_placements_user_idx ON bracket_placements (contest_id, user_id);

-- 1. orphans
INSERT INTO bracket_entries (contest_id, user_id, name, is_primary, lineup, meta, score, max_score, ranks, submitted_at, created_at)
SELECT e.contest_id, e.user_id, 'My bracket', true, COALESCE(e.lineup, '{}'::jsonb), COALESCE(e.meta, '{}'::jsonb),
       e.score, e.max_score, e.ranks, e.submitted_at, e.created_at
  FROM contest_entries e
  JOIN contests c ON c.id = e.contest_id AND c.game_type = 'bracket'
 WHERE NOT EXISTS (SELECT 1 FROM bracket_entries b WHERE b.contest_id = e.contest_id AND b.user_id = e.user_id)
ON CONFLICT DO NOTHING;

-- 2. a newer contest_entries copy wins over a stale primary
UPDATE bracket_entries b
   SET lineup = COALESCE(e.lineup, '{}'::jsonb), meta = COALESCE(e.meta, '{}'::jsonb), submitted_at = e.submitted_at, updated_at = now()
  FROM contest_entries e
  JOIN contests c ON c.id = e.contest_id AND c.game_type = 'bracket'
 WHERE b.contest_id = e.contest_id AND b.user_id = e.user_id AND b.is_primary
   AND e.updated_at > b.updated_at
   AND (COALESCE(e.lineup, '{}'::jsonb) IS DISTINCT FROM b.lineup OR COALESCE(e.meta, '{}'::jsonb) IS DISTINCT FROM b.meta);

-- 3. every bracket is in the Sportsvyn contest
INSERT INTO bracket_placements (entry_id, contest_id, user_id, league_id, created_at)
SELECT b.id, b.contest_id, b.user_id, NULL, b.created_at FROM bracket_entries b
ON CONFLICT DO NOTHING;

-- 4. the leagues: chosen, else the primary; capped, primary first then oldest; members only, never the house
WITH bl AS (                                   -- leagues that play The Bracket (lib/leagues/scope.js boardLeagues)
  SELECT l.id FROM player_leagues l
   WHERE to_jsonb(l)->>'scope' = 'crew'
      OR (to_jsonb(l)->>'scope' IS NULL AND EXISTS (SELECT 1 FROM player_league_games g WHERE g.league_id = l.id AND g.game_type = 'daily'))
      OR EXISTS (SELECT 1 FROM player_league_games g WHERE g.league_id = l.id
                    AND g.game_type IN ('bracket', 'run') AND (g.sport IS NULL OR g.sport = 'cfb'))
),
cand AS (                                      -- every (league, member's bracket) in a bracket contest
  SELECT bl.id AS league_id, b.id AS entry_id, b.contest_id, b.user_id, b.is_primary, b.created_at,
         EXISTS (SELECT 1 FROM league_bracket_entries x WHERE x.league_id = bl.id AND x.entry_id = b.id) AS chosen,
         EXISTS (SELECT 1 FROM league_bracket_entries x WHERE x.league_id = bl.id AND x.user_id = b.user_id AND x.contest_id = b.contest_id
                    AND EXISTS (SELECT 1 FROM bracket_entries y WHERE y.id = x.entry_id)) AS has_choice
    FROM bl
    JOIN league_members m ON m.league_id = bl.id
    JOIN users u ON u.id = m.user_id AND u.is_house IS NOT TRUE
    JOIN bracket_entries b ON b.user_id = m.user_id
    JOIN contests c ON c.id = b.contest_id AND c.game_type = 'bracket'
),
pick AS (
  SELECT cand.*, row_number() OVER (PARTITION BY league_id, contest_id, user_id ORDER BY is_primary DESC, created_at ASC, entry_id ASC) AS n
    FROM cand
   WHERE (has_choice AND chosen) OR (NOT has_choice AND is_primary)
)
INSERT INTO bracket_placements (entry_id, contest_id, user_id, league_id)
SELECT p.entry_id, p.contest_id, p.user_id, p.league_id
  FROM pick p
  LEFT JOIN league_bracket_settings s ON s.league_id = p.league_id AND s.contest_id = p.contest_id
 WHERE p.n <= COALESCE(s.max_entries, 1)
ON CONFLICT DO NOTHING;
