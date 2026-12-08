# The Run join-first (Part B): how it is stored today and the proposed model. Mapping only, 8 Dec

Nothing here is built. No product code, no migration file and no PR. The SQL in section 2 is a proposal.

## 1. Today: sixes, burn, settle, house, boards, lock

- **Storage.** There is one table, `contest_entries`, keyed on `UNIQUE (contest_id, user_id)`. Each Run round is its own
  `contests` row (`game_type 'run'`, `sport` cfb|nfl|mlb, `season_year`, `week` or `meta.roundIndex`, `meta.preview`,
  `meta.matchIds`, `board` = the clubs). A six is `contest_entries.lineup`, a jsonb object keyed by slot:
  `{qb:{playerId,teamId,kind,position,name,team,at}, ...}`. Settle writes `score`, `base_score` and `meta.run`
  (`state`, `filled`, `dnfSlots`, `out`, `raw`, `preview`). This gives one six per user per round, and the same six
  counts on every board.
- **Writes.** `lib/run/entry.js saveRunPick` writes with `lineup || {slot:..}` (a top-level object merge, upsert).
  `clearRunPick` writes `lineup - slot`. The doors are `app/actions/runCfp.js` (football) and `app/actions/run.js` (MLB).
- **Burn.** `lib/run/pool.js usedPlayers(user, season, {excludeContestId, preview, sport})` reads every one of the
  user's `contest_entries` for that sport, season and preview, then runs `burnedFrom`. Void games do not burn.
  Football burns at kickoff (`burnOnKickoff`): a pick in an unsettled round counts as burned only once his club has
  started. `lib/run/cfp.js burnedList` builds the "Burned so far" line.
- **Lock.** Each club locks on its own (`rules.js clubStarted`): a club is locked once its first game of the round is
  live or final, or its kickoff has passed. `refuseReason` refuses a swap into a locked slot or a clear of one
  (`game_started`). Every check reads the round's matches. Nothing about the lock is stored per entry.
- **Settle.** `lib/run/settle.js settleRunRound` loops over every `contest_entries` row of the round and scores it.
  It is not per board.
- **House.** `lib/house/run.js` files persona sixes through `saveRunPick`, so they land in `contest_entries`.
  `scripts/run-house-refile.mjs` reads them. Boards tag house rows.
- **Boards.** `lib/run/board.js runBoard` and `lib/boards/mlb.js runLive`. The Sportsvyn board is every row. A league
  board uses the same rows filtered to `memberIds` (`league_members`), with `joinedAt` so a member scores only from
  rounds that locked after they joined (`leagueView.countsForMember`). `boardScope` and `leaguesForBoard` decide which
  leagues show: crews, plus any league with a (run, sport) game. `boardRanks.js` prints the reader's rank on each board.
- **Joins.** After a league join, `lib/leagues/gameHeadline.js joinedHref` sends a Run league member to
  `/run/cfp?joined=<id>`. That is Your six with a banner, and nothing is chosen there.
- **Other `contest_entries` readers to keep working:** `lib/run/alerts.js` and `statusAlerts.js` (swap and status
  pushes), `lib/games/playRegistry.js` and `lib/featured.js` (has a six), `lib/leagues/crewBoard.js`,
  `leagueInvites.js` and `results.js` (league standings), and `lib/email/morningSend.js`. The wipe script
  `scripts/run-preview-wipe.mjs` walks every foreign key to `contests` at run time, so any new child table with an
  `ON DELETE CASCADE` foreign key is covered without editing the script.

## 2. Proposed model: the Sportsvyn six stays in `contest_entries`, and the league sixes go in one new table

The Sportsvyn six **is** the `contest_entries` row. That keeps settle, house, alerts, play cards and the other 11 games
exactly as they are. A user is in the Sportsvyn contest for a season once they have any row for that
(sport, season, preview). Saying "Yes" with no picks yet writes an empty row, which is the opt-in marker. That is the
same state today as a six someone filled and then cleared.

```sql
-- 162_run_league_sixes.sql - JOIN-FIRST, THE RUN: one six per contest per round.
-- contest_entries stays THE SPORTSVYN SIX. A league six is a run_league_sixes row:
--   linked = true  -> a POINTER: the league plays this round with the user's contest_entries six (lineup unused, '{}')
--   linked = false -> its own six in lineup, scored into score/meta here by settle
-- A row per (round, user, league) = "in this league's contest this round". No row = not entered.
-- undo: DROP TABLE IF EXISTS run_league_sixes;
CREATE TABLE IF NOT EXISTS run_league_sixes (
  id           serial PRIMARY KEY,
  contest_id   integer NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  league_id    integer NOT NULL REFERENCES player_leagues(id) ON DELETE CASCADE,
  linked       boolean NOT NULL,
  lineup       jsonb   NOT NULL DEFAULT '{}'::jsonb,
  submitted_at timestamptz,
  score        numeric,
  meta         jsonb   NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contest_id, user_id, league_id)
);
CREATE INDEX IF NOT EXISTS run_league_sixes_board_idx ON run_league_sixes (league_id, contest_id);
CREATE INDEX IF NOT EXISTS run_league_sixes_user_idx  ON run_league_sixes (user_id, league_id);

-- BACKFILL: every existing six stays on every league board it is on today, as a LINKED row.
-- Football only (cfb, nfl). The MLB Run is over for the year and its boards stay on today's member filter.
WITH rl AS (                                   -- the leagues on a Run board: lib/leagues/scope.js boardLeagues
  SELECT l.id, s.sport FROM player_leagues l CROSS JOIN (VALUES ('cfb'), ('nfl')) s(sport)
   WHERE to_jsonb(l)->>'scope' = 'crew'
      OR (to_jsonb(l)->>'scope' IS NULL AND EXISTS (SELECT 1 FROM player_league_games g WHERE g.league_id = l.id AND g.game_type = 'daily'))
      OR EXISTS (SELECT 1 FROM player_league_games g WHERE g.league_id = l.id AND g.game_type = 'run'
                   AND (g.sport IS NULL OR g.sport = s.sport))
)
INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked, submitted_at, created_at)
SELECT e.contest_id, e.user_id, rl.id, true, e.submitted_at, e.created_at
  FROM contest_entries e
  JOIN contests c ON c.id = e.contest_id AND c.game_type = 'run' AND c.sport IN ('cfb', 'nfl')
  JOIN rl ON rl.sport = c.sport
  JOIN league_members m ON m.league_id = rl.id AND m.user_id = e.user_id
  JOIN users u ON u.id = e.user_id AND u.is_house IS NOT TRUE           -- the house plays Sportsvyn only
ON CONFLICT DO NOTHING;
```

How the code uses it:

- **Gap safety.** This follows Part A's `tables.js` probe (`entriesOn`/`present`). Until 162 exists, every path runs
  today's member filter.
- **Rounds carry forward.** When the next round opens, each league row is carried over the same way: a linked row
  stays linked, and an unlinked row starts empty with `submitted_at` NULL. An empty unlinked row is neither ranked
  nor settled, matching a Sportsvyn player with no row.
- **League board.** It ranks only that league's rows. A linked row is scored from `contest_entries`, and an unlinked
  row from its own lineup and score. The `joinedAt` rule stays.
- **Sportsvyn board.** No change, because it is `contest_entries`.
- **Settle.** It also scores the unlinked rows with the same `scoreRoster`.

## 3. Linked: a pointer, not copied rows (recommended)

- **Pointer.** A linked row is a flag with no lineup. Edits to the Sportsvyn six are the league's six by
  construction, so there is no sync step and no drift. Settle scores the six once, and the board reads that score.
  Copying would need a fan-out write on every save and clear. Each copy would need its own lock check, so a failure
  part-way would leave the league six different from the Sportsvyn six while the switch still says "same". It would
  also double settle's work.
- **Picking while linked** writes the Sportsvyn six and checks it against the Sportsvyn burn. That is "a linked six
  shares the Sportsvyn burn". Linking requires being in the Sportsvyn contest. If the user is not in it, "Add my six"
  is offered only together with "Yes" to the Sportsvyn contest, so the link can never auto-add anyone to Sportsvyn.
- **Burn for an unlinked league entry** is the players used by that league's own six in earlier rounds of the
  season. A linked row in an earlier round counts with that round's Sportsvyn six, which is settled and frozen.
- **Unlinking mid-round, before any club has locked.** In one transaction the row becomes `linked=false` and
  `lineup` = a copy of the current Sportsvyn six (`submitted_at` = now). From that moment the two sixes diverge.
  The burn history is copied without a second write. Earlier rounds were linked, so they resolve to frozen
  Sportsvyn sixes, and the league's burn list at that moment equals the Sportsvyn burn list. Later picks burn only in
  the contest that made them.
- **Unlinking mid-round after some clubs have locked.** The copy is still the whole six. Slots whose club has
  started come across unchanged and stay sealed in the league six (`game_started` refuses swapping or clearing
  them). Those players are already burned in both contests, because both sixes used them at kickoff. Only slots on
  clubs that have not started can change. Unlinking never changes a locked slot, because the copy is identical.
- **Linking again mid-round** is allowed only if every slot whose club has started matches the Sportsvyn six;
  otherwise it is refused with `game_started`. If allowed, the row becomes `linked=true`, `lineup='{}'`. Earlier
  rounds keep their own rows. While linked, the entry uses the Sportsvyn burn.

## 4. Existing entries: the backfill and the counts

- **The rule.** Every existing football six stays in Sportsvyn (its `contest_entries` row is unchanged), and it gets
  a linked row in every Run board league the user is a member of today. The house gets no league rows. The board's
  `joinedAt` filter still hides rounds that locked before a member joined, so every board looks exactly as it does
  today.
- **At runtime.** A six written by legacy code in the gap after 162 is applied, during the probe's 30 s negative
  cache, is adopted the same way. The window is taken from `schema_migrations.applied_at` for 162, plus 5 minutes.
  The member must have joined the league before the row was written. A user who joins a league after that gets the
  Join step and is never auto-added.
- **DEV.** There are 0 football Run contests, so the backfill writes 0 rows.
- **PROD (read-only SELECT, 8 Dec).** There are no CFP Run contests yet; Round 1 opens on 18 Dec. The only football
  Run rounds are the NFL TEST rounds:

  | contest | round | sixes | of which house |
  |---|---|---|---|
  | 264 | TEST RD 1 | 5 | 3 |
  | 263 | TEST RD 2 | 3 | 3 |

  The backfill would write 8 linked rows (2 users, 5 leagues/crews), all on TEST rounds that will be wiped. There are
  1 cfb and 2 nfl Run leagues, with 1 and 4 members.
- **So for the CFP the backfill is effectively empty.** Every CFP six will be made under the new rules. That is the
  case for landing this before 18 Dec.

## Rulings needed from Derik

1. A member who joins mid-tournament and picks a different six starts with an empty burn list in that league.
   Proposed: yes. The league is its own contest.
2. Linking needs the user to be in the Sportsvyn contest, and "Add my six" without "Yes" is refused with a line
   explaining why.
3. Linking again mid-round is refused once a slot that differs from the Sportsvyn six has locked.
4. The MLB Run keeps today's member-filter boards, because its season is over.
