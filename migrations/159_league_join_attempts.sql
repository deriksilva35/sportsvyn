-- 159_league_join_attempts.sql - A JOIN THAT DID NOT HAPPEN IS WRITTEN DOWN (join-roundtrip, 6 Dec).
--
-- league_events gains two kinds: 'join_refused' (a known league said no: full, started,
-- removed; payload.reason is the REFUSALS key, payload.via 'code' | 'link') and
-- 'join_error' (the join threw; payload.error is the message). Vercel keeps runtime
-- logs for one day; these rows are how a friend's failed join is still visible next
-- week. One row per (league, reader, reason, UTC day) through the existing UNIQUE
-- (league_id, kind, user_id, period_key = '<reason>:<YYYY-MM-DD>'); a repeat bumps
-- payload.count. The "Latest in the league" strip never reads them (STRIP_KINDS in
-- lib/leagues/events.js).
--
-- Numbered 159 because 158_league_invites.sql is held by PR #151.
--
-- The app writes these with a swallowed catch, so the deploy works before this is
-- applied (the old CHECK refuses the row; the join answer is unchanged).
--
-- Idempotent: the CHECK is dropped and re-added with the wider list.
--
-- UNDO: DELETE FROM league_events WHERE kind IN ('join_refused', 'join_error');
--       ALTER TABLE league_events DROP CONSTRAINT IF EXISTS league_events_kind_check;
--       ALTER TABLE league_events ADD CONSTRAINT league_events_kind_check
--         CHECK (kind IN ('join', 'period_winner', 'took_first', 'chopped'));

ALTER TABLE league_events DROP CONSTRAINT IF EXISTS league_events_kind_check;
ALTER TABLE league_events ADD CONSTRAINT league_events_kind_check
  CHECK (kind IN ('join', 'period_winner', 'took_first', 'chopped', 'join_refused', 'join_error'));
