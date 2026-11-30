# The Run, football seam (design, doc only)

Written 30 Nov 2026 against origin/main ba87dc92. No code changes in this PR.
Goal: run The Run (nine picks a round, four rounds, the burn) on the CFP
(Dec-Jan) and the NFL playoffs (Jan-Feb) without forking lib/run/.

## Two corrections to the brief, found while reading

1. BDL live CFB lines do NOT land in cfb_player_game_stats. lib/cfb/bdlLive.js
   writes `cfb_live_player_lines` (migration 080), keyed `(match_id,
   bdl_player_id)` in BDL's own id space. `cfb_player_game_stats` (078) is
   CFBD-only, keyed `(player_id -> players.id, match_id)`. The two are never
   blended and there is NO cross-reference between the id spaces (080's own
   column comment). lib/cfb/boxScore.js `cfbBoxScoreFor(matchId, status)` picks
   the table by status. This makes player identity the top risk (see Risks).
2. The per-club cap breaks every two-club round. lib/run/rules.js:41
   `MAX_PER_CLUB = 3`, enforced at :192. With two clubs alive (World Series
   today; CFP final and Super Bowl tomorrow) only 6 of 9 slots can be filled,
   so every complete roster is 'short'. Worth checking what the 2026 World
   Series boards actually look like; football needs a per-round cap either way.

## 1. Sport on the contest

`contests.sport` already exists: migration 067 line 25, `sport text NOT NULL
DEFAULT 'nfl'`, no CHECK. The unique index `idx_contests_week (game_type,
sport, season_year, week)` (067:49, rebuilt in 136) already keys a Run round per
sport, so `('run','cfb',2026,1)` and `('run','mlb',2026,1)` coexist. No schema
change is needed for the contest itself.

Every hardcoded 'mlb' in The Run (grep of lib/run, lib/house/run.js, pickRun.js):

| Site | What it scopes |
|---|---|
| lib/run/create.js:100 | `seedsFor`: team_records JOIN leagues slug 'mlb' |
| lib/run/create.js:127 | `ensureRunRound`: existing-round lookup |
| lib/run/create.js:152 | `ensureRunRound`: INSERT ('run','mlb',...) |
| lib/run/create.js:161 | `ensureRunRound`: raced re-read |
| lib/run/create.js:208 | `currentRunRound` |
| lib/run/create.js:227 | `settledRounds` |
| lib/run/preview.js:72, :146, :157, :165 | MLB regular-season preview days (stay MLB-only) |
| lib/run/pool.js:155 | `usedPlayers` (the burn read) |
| lib/run/pool.js:335, :340 | `lastLineupsByClub` (batting orders, MLB-only concept) |
| lib/run/settle.js:120 | `boxForRound` reads `mlb_player_game_stats` |
| lib/run/settle.js:275 | `settleDueRun` |
| lib/run/board.js:36, :48 | season board reads |
| lib/mlb/series.js:161 | `seriesFor`: leagues slug 'mlb' (create.js:20, settle.js:189, entry.js:111) |

Sport-shaped imports (not string literals, same coupling):
create.js:20-24 (`seriesFor`, `probablesByMatch`, `isPlaceholderKickoff`,
`SERIES_IN_ROUND` at :132); settle.js:21-22 (`slotPoints/batLine/armLine`,
kickoffTbd); rules.js:35 and :37-46 (`ARM_SLOTS/BAT_SLOTS`, `ROUNDS`,
`ROUND_LABEL`, `kindOf`); pool.js:16-19 (`fetchRoster/fetchSeasonStats/
kindOfPosition` from lib/october/pool.js = BDL MLB); entry.js:13-17
(`surname`, `RULES_LINE`, kickoffTbd); board.js:11 (`round1`, harmless).
entry.js:23 and :64 filter only `game_type = 'run'` by contest id, which is
already sport-safe.

The change: a sport registry, `lib/run/sports.js`, one entry per sport:

```js
SPORTS = { mlb: {...}, cfb: {...}, nfl: {...} }
// each: { league, rounds, roundLabel, slots, kindOf, capFor(round, clubs),
//         scorer, readRoundLines, bracket(round, season), seeds(season),
//         poolFor(contest), isTbd(kickoffAt), seasonNow(now) }
```

Threading: every function above takes `sport` (default 'mlb' so MLB callers
and tests are unchanged), and every SQL literal becomes `${sport}`.
`currentRunRound` MUST take a sport: the CFP and the NFL playoffs overlap in
January, so "the current Run round" is ambiguous without it. Callers:
app/run/page.js, app/run/board/page.js, app/actions/run.js,
app/api/cron/run-settle/route.js, app/api/cron/run-nudge/route.js. The pages
get a sport segment or query (`/run?sport=cfb`, or `/run/cfb`); the cron loops
`settleDueRun` and `ensureRunRounds` over the registry's in-season sports.
House: lib/house/run.js `fileRun` / `fileRunRound` read `contest.sport` and pass
it through; no new argument at the call sites.

## 2. Scorer interface

```js
scorer = { slots, kindOf(slot), lineScore(slot, row), lineText(slot, rows), rulesLine }
```

- Baseball: lib/mlb/fantasyPoints.js unchanged. `lineScore` = today's
  `slotPoints(kindOf(slot), row)`; `lineText` = settle.js's `summarise`
  (`batLine`/`armLine`); `rulesLine` = `RULES_LINE`.
- Football: REUSE `fantasyPoints(statLine, 'ppr')` from lib/fantasy/scoring.js
  (the product's one football scorer; the Weekly calls it in
  lib/weekly/settle.js:87 `poolWithScores`, with `toStatLine` from
  lib/fantasy/playerStats.js:76). NFL rows go through `toStatLine` as is. CFB
  rows need a ~10-line adapter `cfbStatLine(row)` because 078's names differ:
  `fum_lost -> fumblesLost`, `xpm -> xp`, `pass_int -> int` (same), `rush_car`
  unused. No copy of the points table anywhere.

`scoreRoster` (settle.js:32) becomes sport-agnostic by taking the scorer: the
`slot === 'arm1' || slot === 'arm2'` test at :63 and :85 becomes
`scorer.lineScore(slot, g)` / `scorer.lineText(slot, games)`. Per-row keying
(`r.bdl_player_id` at :35) becomes `r.player_id`, which each sport's reader
aliases.

Football slot shape, nine to keep ROSTER_SIZE = 9 and the 3x3 card:

    QB, RB, RB, WR, WR, WR, TE, FLEX, FLEX     (FLEX = RB/WR/TE)

Eligibility reuses lib/daily/boardShape.js `eligibleForSlot(position, slot)`.
No K: BDL's live CFB feed carries no kicking (080 header), so a kicker would
read 0 all game and jump at the final; scoring is a flat 3 per FG anyway
(scoring.js header). No DST: the Weekly has none and CFB has no team-defense
line. Slot keys stay unique strings for the lineup jsonb: `qb, rb1, rb2, wr1,
wr2, wr3, te, flex1, flex2`; `kindOf` maps to the position group.

Cap (RULED 30 Nov): NO club cap for the CFP. `MAX_PER_CLUB = 3` stays and
stays MLB-only; the football Run skips the per-club check entirely (the
sport-keyed rules pick the check, not a per-round formula). MLB's World Series
6-of-9 cap is filed as its own fix for next October, not part of this work.

## 3. Stats-read interface

`readRoundLines(sport, matchIds) -> [{ match_id, player_id, kickoff_at, source, ...cols }]`

- mlb: settle.js:113 `boxForRound` as is, `player_id = bdl_player_id`.
- nfl: `nfl_player_game_stats` (049), `player_id = nfl_player_id`, the column
  list from lib/weekly/pool.js:204 `weekScores` but filtered by match id, not
  week. BDL; fills as the sweep lands games (lib/weekly/live.js header).
- cfb: per match, by `matches.status`, the same switch as
  lib/cfb/boxScore.js `cfbBoxScoreFor`:
  - `final` and present in `cfb_player_game_stats` (078): CFBD complete rows,
    `player_id = players.id`, includes `fum_lost`. `source: 'cfbd'`.
  - otherwise (live, or final inside CFBD's ~35 min lag): `cfb_live_player_lines`
    (080), BDL, NO fumbles, NO kicking. Each row must be mapped
    `bdl_player_id -> players.id` (see Risks 1); an unmapped row is dropped
    and counted, never scored to a guessed player. `source: 'bdl'`.

Fumbles land only at the CFBD final, so a live CFB score moves at the final
(-2 per lost fumble, and any BDL-vs-CFBD count drift). The card labels a CFB
slot "live" until `source = 'cfbd'`. The settle gate for cfb additionally
requires every round match to have CFBD rows (a round never settles on BDL
lines); lib/cfb/finalKick.js already kicks the CFBD import at each final, the
hourly cron is the backstop.

## 4. Rounds and the bracket

Round keys:

| Sport | rounds (week 1-4) | games | byes |
|---|---|---|---|
| cfb | first_round, quarterfinal, semifinal, final | 4, 4, 2, 1 | seeds 1-4 in first_round |
| nfl | wild_card, divisional, conference, super_bowl | 6, 4, 2, 1 | the two 1 seeds in wild_card |

One game per club per round, so a "series" is best-of-1: `shapeSeries`
(lib/mlb/series.js:39) generalises with `bestOf = 1` and `clinch = 1`; the
settle gate ("every series has a winner") then reads "every game final",
unchanged in code. Byes ride the existing `byeClubs` path in
create.js `boardFor`.

Where the bracket comes from today: nowhere for football. `matches.stage`
exists (006:30, no CHECK, MLB writes it from scripts/mlb-postseason-import.mjs)
but nothing writes it for CFB or NFL. CFB postseason games arrive via
lib/gridiron/sync.js (CFBD `/games?seasonType=postseason`, `season_phase
'POST'`, line 482) with no round: the loop does not keep CFBD's `notes` field
("CFP First Round" etc., to be confirmed by a probe), and every bowl shares
`week 1`. NFL POST rows come from BDL (sync.js:348) with only `postseason:
true` and a week. Seeds: lib/cfb/rankings.js imports AP and Coaches; the CFP
committee ranking is not imported, and CFB `team_records.playoff_seed` is not
written.

Proposal:
- `scripts/cfb-postseason-import.mjs` (and `nfl-` twin), the analogue of
  mlb-postseason-import: stage by CFBD `notes` (sync.js stores
  `metadata.cfbd_notes`), fall back to bracket backtracking (a quarterfinal is
  the game a first-round winner plays next); NFL by POST week (1-4 or 19-22,
  probe which). Seeds from the bracket itself for CFB (first-round pairs
  5v12, 6v11, 7v10, 8v9; QF hosts are 1-4) or a hand-entered list on
  selection day (Sun 6 Dec 2026). Writes `matches.stage`, then calls
  `ensureRunRounds(season, { sport })`.
- `services/cfb-advance` (+ `nfl-advance`), copied from services/mlb-advance:
  prod preload, lock, one journal line, alert on unplaced. Triggered (a) by the
  live poller when the LAST game of a stage goes final (a `kickIfStageDone`
  beside lib/mlb/advanceKick.js `kickIfDayDone`, keyed by stage not ET day),
  and (b) a daily timer as the safety net. Both run from the deployed release
  (CLAUDE.md "Droplet services run a deployed commit").
- Spread-out dates. CFP 2026-27: first round ~18-20 Dec, QF ~31 Dec-1 Jan, SF
  ~8-9 Jan, final ~19 Jan. The round opens the moment the previous stage's last
  game is final AND the next stage's matchups are all known (`round-incomplete`
  refusal already exists), so a round can sit open for 10+ days. That is fine:
  locks are per club (rules.js `clubLockAt`). Two adjustments: `settles_at`
  (create.js:152, first pitch + 14 days) is a void cutoff, keep 14 days from the
  round's first kickoff; and the run-nudge cron should nudge on "first lock in
  24 h", not on round open. QF and SF games are split across days, which the
  per-club lock already handles.

## 5. Burn and house

- `burnedFrom` (pool.js:186) is sport-agnostic except `for (const slot of
  SLOTS)` at :201: pass the sport's slots. `usedPlayers` (pool.js:142) needs
  `sport` in its WHERE (:155). Player ids are per-sport id spaces, so the burn
  must never cross sports (the WHERE guarantees it).
- `runPool` (pool.js:67) is MLB through and through (BDL MLB roster + season
  stats via lib/october/pool.js). Football needs `poolFor(contest)`:
  - cfb: `players.id` + `cfb_player_season_stats` (077, has `position`) for
    clubs alive; PPG = `fantasyPoints(cfbStatLine(season row)) / games`. CFBD's
    game box has no position, so position comes from 077 or BDL live lines.
  - nfl: `nfl_players` + lib/weekly/seasonLine.js (already PPR per game).
  - The panel groups (`clubStarters`, `LEAD_GROUPS`: lead/nine/bullpen/bench)
    are baseball words. Football groups: by position, depth by PPG.
- With the burn, finalists' starters are often spent by round 4. The pool
  must include depth (backup QB, RB3, WR4), not only starters.
- lib/house/pickRun.js:20 derives kind from the slot prefix (`arm`/`bat`) and
  :28 loops `SLOTS`: take `scorer.slots` and `scorer.kindOf` instead, with a
  FLEX candidate set of RB/WR/TE. `homerRun` uses HOMER_TEAMS
  (`KC, GB, DAL, BUF`, personas.js:136), which already fits NFL; for CFB it is
  all chalk unless a CFB homer list is added (ruling, not code).
- lib/house/run.js `fileRun` (:197) filters `LEAD_GROUPS` at :210: the football
  pool needs its own "what a reader sees first" cut or the house files short.

## 6. Migrations

None required for the seam: `contests.sport`, `matches.stage` and
`players.external_ids` all exist. One recommended, numbered as the next free
file on origin/main at transcription (151 is the highest today):

- `NNN_players_bdl_ncaaf_id.sql`: partial unique index on
  `players ((external_ids->>'bdl_ncaaf'))`, the cross-reference that lets a
  live BDL line resolve to a CFBD `players.id` (pattern of 032). Data fill is a
  script (name + team match, ambiguity reported, never guessed: the
  lib/gridiron/nameMatch.js posture). Needs Derik's approving review.

## 7. Files and estimate

New (8): lib/run/sports.js; lib/run/football.js (slots, cfbStatLine,
readRoundLines cfb/nfl, poolFor); lib/football/bracket.js (stage + seeds, pure);
scripts/cfb-postseason-import.mjs; scripts/nfl-postseason-import.mjs;
services/cfb-advance/ (index.mjs + unit files, NFL as a `--sport` flag on the
same service); lib/cfb/playerXref.js + script for the BDL id fill; migration
NNN. Plus tests beside each.

Changed (16): lib/run/create.js, preview.js (sport default only), pool.js,
settle.js, entry.js, board.js, rules.js, alerts.js; lib/mlb/series.js
(`shapeSeries` best-of-1, league param); lib/house/run.js, pickRun.js;
lib/gridiron/sync.js (keep CFBD notes); services/live-poller/index.mjs (stage
kick); app/run/page.js, app/run/board/page.js, app/actions/run.js; plus the two
crons (run-settle, run-nudge) and components/run/* for slot labels.

| Piece | Relays | Hours |
|---|---|---|
| A. sport param threaded, MLB unchanged (registry, SQL, tests green) | 1 | 4 |
| B. scorer + readRoundLines (mlb/nfl/cfb), cap per round | 1 | 4 |
| C. CFB identity xref (migration, fill script, measured match rate) | 1 | 4 |
| D. bracket: CFBD notes, stager scripts, seeds | 1 | 4 |
| E. cfb-advance service + poller stage kick + timer | 1 | 3 |
| F. football pool + panel groups + house pickers | 1 | 5 |
| G. UI: sport routing, slot labels, rules line, live/final label | 1-2 | 6 |
| Total | 7-8 | ~30 |

Calendar: CFP first round is ~18 Dec, selection Sun 6 Dec. A through F by
~15 Dec is tight but feasible; NFL wild card (~9 Jan) is the safer first
football launch, with CFB joining from the quarterfinal if the xref lags.

## Risks

1. CFB player identity. Picks must carry one id; CFBD (`players.id`) and BDL
   (`bdl_player_id`) have no cross-reference. Without the xref, live CFB scores
   are blank until the CFBD final (~35 min after). Mitigation: piece C, and a
   card that says "scores at the final" rather than showing 0.
2. Fumbles-at-final rescoring. BDL has no fumbles or kicking; the CFBD final
   can lower a score and reorder the board. The round settles only on CFBD
   rows; live is labelled live.
3. Bracket data. No stage or seed for any football postseason game today;
   CFBD `notes` is unprobed, and the committee ranking is not imported. A wrong
   stage opens the wrong round. The stager refuses rather than guesses (MLB's
   posture) and alerts.
4. Two-club cap. Resolved for football (no cap, ruled 30 Nov). MLB keeps
   MAX_PER_CLUB = 3; the World Series 6-of-9 fix is filed for October 2027.
5. Burn depth. By round 4 the finalists' starters may be burned; a starters-only
   pool or house cut files short rosters.
6. BDL ncaaf rate and wall time. Live lines are one call per live game per
   5-min tick (bdlLive.js:286 note, ~5/min of 600) and CFP slates are 1-4 games,
   so rate is not the limit; the risk is the xref fill script hitting rate
   limits on a bulk roster pull. Batch and resume.
7. Overlapping seasons. CFP and NFL Runs are both live in January; any query
   still missing `sport` silently mixes them. Test: a DEV fixture with both
   sports open, every reader asserted per sport.
8. Season year. CFP/NFL January games are `season_year` 2026, but
   app/api/cron/run-settle/route.js:46 `seasonNow = getUTCFullYear()` would ask
   for 2027 in January. It becomes the registry's per-sport `seasonNow`.
