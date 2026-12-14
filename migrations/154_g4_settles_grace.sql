-- 154_g4_settles_grace.sql - crew_stats.g4_board_unsettled lists a board only once
-- now() > settles_at + 9 hours (it fired on the 6 h-after-last-final rule alone, before the settle
-- jobs were even allowed to run). Same column list and order as before: CREATE OR REPLACE VIEW
-- cannot drop or reorder. The same definition lives in scripts/crew-reader-grants.mjs (CREW_VIEWS)
-- so a later grants run does not revert it; scripts/crewReaderGrants.test.mjs holds the two equal.
-- Existing grants on the view survive a REPLACE.
CREATE SCHEMA IF NOT EXISTS crew_stats;

CREATE OR REPLACE VIEW crew_stats.g4_board_unsettled AS WITH b AS (
            SELECT c.id, c.game_type, c.sport, c.season_year, c.week, c.settles_at,
                   count(*) AS games,
                   count(*) FILTER (WHERE m.status = 'final') AS finals,
                   count(*) FILTER (WHERE m.status IN ('final', 'cancelled', 'not_needed')) AS terminal,
                   max(COALESCE((m.metadata->'detail'->>'final_seen_at')::timestamptz, m.updated_at))
                       FILTER (WHERE m.status = 'final') AS last_final
              FROM public.contests c
              CROSS JOIN LATERAL jsonb_array_elements(
                    CASE WHEN jsonb_typeof(c.board) = 'array' THEN c.board ELSE '[]'::jsonb END) AS g(e)
              JOIN public.matches m ON m.id = (g.e->>'match_id')::int
             WHERE c.settled = false
               AND g.e ? 'match_id'
             GROUP BY c.id
          )
          SELECT id AS contest_id, game_type, sport, season_year, week, settles_at, games, finals,
                 last_final, round(extract(epoch FROM (now() - last_final)) / 3600)::int AS hours_since_last_final
            FROM b
           WHERE games > 0
             AND terminal = games
             AND finals > 0
             AND last_final < now() - interval '6 hours'
             AND (settles_at IS NULL OR now() > settles_at + interval '9 hours')
           ORDER BY last_final;
