-- 156_player_status.sql - availability for college players in The Run (CFP).
--
-- No provider exposes it (probed 30 Nov: BDL ncaaf has no injuries route, CFBD has
-- only /player/portal transfers, no opt-outs), so the source is the admin toggle
-- at /admin/player-status. source 'provider' is reserved for a future sync; the
-- merge rule is in lib/run/status.js (a provider write never overwrites an admin
-- row set more recently). No row means active.
CREATE TABLE IF NOT EXISTS player_status (
  id          serial PRIMARY KEY,
  sport       text        NOT NULL,
  player_id   integer     NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  status      text        NOT NULL DEFAULT 'active'
              CHECK (status IN ('active', 'q', 'out', 'opted_out')),
  note        text,
  source      text        NOT NULL DEFAULT 'admin' CHECK (source IN ('provider', 'admin')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text,
  UNIQUE (sport, player_id)
);
CREATE INDEX IF NOT EXISTS player_status_flagged_idx ON player_status (sport, status) WHERE status <> 'active';
