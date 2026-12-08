# The Run join-first (Part B): how it is stored today and the APPROVED model, 8 Dec

Approved by Derik on 8 Dec with changes, and BUILT on branch run-join-first (migration 162). The approved changes:
rulings 1-4 yes; NO BACKFILL (162 is the table and indexes only); crews are join-first too (first-six sheet + Manage
contests); an EMPTY six is no entry anywhere; the joinedAt filter stays as a backstop only; a league delete/leave
cascades its sixes. Section 2 shows the migration as built; sections 4-5 replace the backfill.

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
  left_at      timestamptz,                 -- left this contest: a tombstone the next round does not carry
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contest_id, user_id, league_id)
);
CREATE INDEX IF NOT EXISTS run_league_sixes_board_idx ON run_league_sixes (league_id, contest_id);
CREATE INDEX IF NOT EXISTS run_league_sixes_user_idx  ON run_league_sixes (user_id, league_id);

```

How the code uses it:

- **Gap safety.** This follows Part A's `tables.js` probe (`entriesOn`/`present`). Until 162 exists, every path runs
  today's member filter.
- **Rounds carry forward.** When the next round opens, each league row is carried over the same way: a linked row
  stays linked, and an unlinked row starts empty with `submitted_at` NULL. An empty unlinked row is neither ranked
  nor settled, matching a Sportsvyn player with no row.
- **League board.** It ranks only that league's rows. A linked row is scored from `contest_entries`, and an unlinked
  row from its own lineup and score. House rows and left rows are never read. The `joinedAt` filter stays, as a
  BACKSTOP ONLY: with no backfill, a league row exists only because the member entered, so it can no longer hide
  anything the rows themselves would show. It is kept for the gap (no 162) and against a stray row.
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

## 4. Existing entries: NO BACKFILL (approved)

- **The rule.** 162 creates the table and its indexes only. An existing football six stays a Sportsvyn six; it is on
  no league board until its owner enters that league (Join step, Manage contests, or the first-six crew sheet). A six
  written the old way in the gap is likewise a Sportsvyn six only.
- **PROD (read-only SELECT, 8 Dec).** No CFP Run contests yet (Round 1 opens 18 Dec). The only football Run rounds are
  the NFL TEST rounds 264 (5 sixes, 3 house) and 263 (3 sixes, all house). They get no league rows and are wiped as
  planned (run-preview-wipe; run_league_sixes is in its FK walk), not by this PR and not on PROD by a session.
- **DEV.** 0 football Run contests.

## 5. Crews, empty sixes, leaving

- **Crews are join-first.** A crew member's six is in no crew until they switch it on. When a member saves the FIRST
  six of the season, a one-time sheet asks "Also play this six in: [crews]", one switch per crew, all OFF; ON writes a
  linked row. The same choice stays on Your six under "In N contests · Manage ›" (Part A's BracketContests line).
- **An EMPTY six is no entry.** The Sportsvyn opt-in is an empty `contest_entries` row. It is not ranked, not settled
  as 0 (settle leaves it unscored), not on the live round, and not "has a six" on Play, featured, the unset/settle
  pushes, status (swap) alerts or the morning email. Each reader has a test (lib/run/joinFirstRun.test.mjs).
- **Leaving.** Leaving a league's contest mid-round sets `left_at` (refused once a pick has kicked off); the next
  round does not carry it. Deleting a league, or a member leaving it, removes its rows by FK cascade.

## Rulings (all approved 8 Dec)

1. A member who joins mid-tournament and picks a different six starts with an empty burn list in that league.
   Proposed: yes. The league is its own contest.
2. Linking needs the user to be in the Sportsvyn contest, and "Add my six" without "Yes" is refused with a line
   explaining why.
3. Linking again mid-round is refused once a slot that differs from the Sportsvyn six has locked.
4. The MLB Run keeps today's member-filter boards, because its season is over.
