-- ============================================================================
-- Migration 155 - players.external_ids->>'bdl_ncaaf' partial unique
-- ============================================================================
-- Purpose: the cross-reference that lets a live BDL ncaaf line
--          (cfb_live_player_lines.bdl_player_id, migration 080) resolve to a
--          CFBD-keyed players.id. The Run's football seam (docs/design/
--          football-run-seam.md section 3, Risk 1) reads live lines through it.
--          Filled by scripts/cfb-player-xref.mjs (name + team match, ambiguity
--          reported and skipped, never guessed).
--
-- Shape:   PARTIAL unique, the pattern of 032: only rows that HAVE a
--          bdl_ncaaf id are constrained, so one BDL id can never point at two
--          players rows. Rows without the key are exempt.
--
-- Safe:    no row carries the key yet (the fill script is the only writer), so
--          there is no conflict surface. Additive, idempotent, transactional.
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_players_bdl_ncaaf
  ON players ((external_ids->>'bdl_ncaaf'))
  WHERE external_ids->>'bdl_ncaaf' IS NOT NULL;

COMMENT ON INDEX uq_players_bdl_ncaaf IS 'Partial unique index - one players row per BDL ncaaf player id. Rows without the key are exempt.';
