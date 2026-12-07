# The Bracket · CFP - design (7 Dec 2026)

Spec: Derik, 7 Dec ("THE BRACKET · CFP · build"). Mocks (locked): docs/design/mocks/bracket-cfp/
BracketPick, BracketTree, BracketBoard (.dc.html, copied from the Design artifact; team names there are
placeholders). Target: live by link Wed 9 Dec. Lock: first First-round kickoff, Fri 18 Dec 5:00 PM PT.

## Principles
- ONE GAME, MANY SHAPES. Nothing in the engine knows "CFP", "12" or "4 rounds". A bracket SHAPE is data;
  the CFP shape and (in March) the 64-team NCAA shape are two values. Scoring, flow-forward, max-left,
  settle and tiebreak take the shape as an argument.
- THE CONTEST SPINE. One `contests` row per (game_type 'bracket', sport, season_year, week 1)
  (idx_contests_week). One `contest_entries` row per user: lineup = picks, meta = tiebreak, score /
  max_score / ranks written by settle. NO MIGRATION (no game_type CHECK exists; columns exist).
- NO PARALLEL BRACKET CODE. CFP arithmetic stays in lib/football/bracket.js (quarterOf, stageBySeeds,
  firstRoundPairs, STAGES); the tree view reuses the existing bracket page styles (app/mlb/bracket,
  components/bracket) where they fit; the board reuses the Run board patterns (#155 YOUR BOARDS control,
  #159 tappable rows) and boardScope/leaguesForBoard.

## The engine (lib/bracketGame/, PURE unless noted)
shape.js
- A shape: `{ key, rounds: [{ key, label, short, points }], slots: [{ id, round, a, b }] }` where each
  side `a`/`b` is `{ seed: n }` (enters here) or `{ from: slotId }` (winner of that slot).
- `cfpShape()` (12 teams): R1 slots by firstRoundPairs ([5,12],[6,11],[7,10],[8,9]); QF slot q (1-4) =
  seed q vs winner of the R1 slot whose quarterOf is q; SF = QF1 v QF4, QF2 v QF3; F = SF v SF.
  Rounds first_round/quarterfinal/semifinal/final, points 10/20/40/80 (280 max). Slot ids stable strings
  ('R1-8v9', 'QF-1', 'SF-14', 'F').
- `ncaaShape(64)` written and tested (6 rounds, 63 slots, 10/20/40/80/160/320) to prove no CFP-only
  assumptions; not wired to any page.
picks.js
- picks = `{ [slotId]: teamId }`; `field` = Map(seed -> teamId).
- `options(shape, field, picks, slotId)` -> the two teams that can be picked there (null side = TBD).
- `setPick(shape, field, picks, slotId, teamId)` -> `{ picks, cleared: [slotIds] }`: flow-forward;
  changing a pick clears every later pick that named the team no longer reaching it.
- `progress(shape, picks)` -> { made, total }; `champion(shape, picks)`; `complete(shape, picks, tb)`:
  every slot picked AND a valid tiebreak {champ, opp}: integers 0-150, champ > opp (a title game has a
  winner).
score.js
- results = `{ [slotId]: { winner: teamId, loser: teamId, final: true, champPts?, oppPts? } }` (slot ids
  resolved from matches by the two teams' seeds; see results.js).
- `score(shape, picks, results)` -> `{ points, maxLeft, perSlot: {right|wrong|dead|open} }`. maxLeft =
  points still possible: an unsettled slot counts only if the picked team is still alive (not eliminated
  in any final). `eliminated(results)` -> Set.
- `rankEntries(entries, results, { titleFinal })` -> rows with rank; ties broken ONLY once the title game
  is final: closest |guess total - actual total|, then closest |guess margin - actual margin|; still tied
  = same rank. Before the title is final, tied points share a rank (ordered by maxLeft, then name).
results.js (DB)
- `bracketResults(contest)`: the CFP matches (league cfb, season, phase POST, stage set) -> slot results,
  each game's slot found by its two teams' seeds (stageBySeeds + quarterOf); finals only for winners.

## Data + server (lib/bracketGame/ + app/actions)
- `ensureBracketContest(sport, season)`: from the stored seeds (team_records.playoff_seed via
  lib/run/create.js seedsFor) - needs all 12; board = the shape + field (team id, abbr, name, colors,
  seed); locks_at = earliest first_round kickoff in matches, else BRACKET_LOCK[2026] =
  '2026-12-19T01:00:00Z' (Fri 18 Dec 5:00 PM PT); a later run moves locks_at to the real first kickoff if
  it differs (cfb-advance calls ensure every run). opens_at now; settles_at = after the final.
- Save (server action): signed in, flag on, now < locks_at (SERVER-SIDE refusal after lock), picks
  validated against options() (no impossible pick stored), tiebreak validated; partial saves allowed
  (a bracket counts on the board only when complete - "N of 11" shown).
- Settle: `settleBracket(contest)` writes score, max_score, ranks for every entry from bracketResults;
  idempotent; contests.settled when the final is final. Hook: services/cfb-advance runs
  ensureBracketContest + settleBracket each run (after the import), and the live poller's stage kick
  already starts cfb-advance after each stage. Also compute at read time so a page is never stale.
- House: The_Chalk = higher seed every game; The_Fade = lower seed every game; The_Gut = seeded-random
  (seed = contest id + persona); The_Homer skips. Filed by ensureBracketContest (once, with a tiebreak:
  chalk 31-24, fade 24-21, gut deterministic). Sportsvyn board only, never on league/crew boards, never
  prizes (the Run rule; lib/house/mark.js).

## Leagues and boards
- gameTypes: add `{ key: 'bracket', label: 'The Bracket', sports: ['cfb'] }`.
- A league whose games include (run, cfb) ALSO plays (bracket, cfb): ONE rule in lib/leagues/scope.js
  playsGame (an alias map `{ 'bracket:cfb': ['run:cfb'] }`), so boardLeagues/leaguesForBoard show it on
  both boards. Crews: on every board, ranking only members with an entry (already the rule).
- Board columns: #, player, champ pick (struck red if eliminated), PTS, MAX. Under each name
  "Title guess 31-24 · 55": only your own before lock, everyone's after. Before lock others' brackets are
  hidden (rows not links, no picks sent to the client); after lock rows link to /bracket/cfp/<handle>.

## Screens (match live site styles; mocks are the layout)
- /bracket/cfp - pick (BracketPick): header pill THE BRACKET · CFP, "Pick all 11 games. Locks <PT>",
  progress bar "N of 11", round chips First round / Quarters / Semis / Title (✓ when done), game cards
  (bowl, PT time, two 46px team buttons, YOUR PICK), champion + tiebreak footer, SAVE · N OF 11. After
  lock it redirects to the view. Changing an early pick shows a warning naming the cleared picks.
- /bracket/cfp/<handle> (and /bracket/cfp/me) - YOUR BRACKET (BracketTree): POINTS / MAX LEFT / CHAMP
  tiles, 4-column tree, green right / red wrong-or-out / grey alive, legend. Another user's only after
  lock.
- /bracket/cfp/board - BracketBoard: tabs (Your bracket / Board / How it works), the #155 YOUR BOARDS
  control (Sportsvyn first), YOU / POINTS / BEST POSSIBLE tiles, the table above.
- /bracket/cfp/how - rules.
- Flags: BRACKET_CFP=on opens the pages by link (off = 404 except admin preview, like RUN_CFP);
  BRACKET_CFP_LOBBY=on lists the Play card (off until Derik says).

## Tests (named in the spec)
flow-forward + dependent clear; lock refuses edits (server); scoring + max-left with eliminations;
tiebreak order (total, then margin) only after the title is final; tiebreak + brackets hidden until lock
(server data); house brackets board-only; one run:cfb league on both Run and Bracket boards; the NCAA
64 shape passes the same engine tests.

## Engine as built (bracket-cfp-engine) - the API the screens read
Interpretations of this doc (nothing renamed):
- contests.board is the FIELD ARRAY `[{ seed, teamId, abbr, name, colors }]` (every game's board is an array);
  the shape rides in `meta.shape` (+ `meta.shapeKey`). `bracketContest()` returns both already built.
- `bracketContest(sport, season)` -> `{ id, sport, season, shape, clubs, field: Map(seed->teamId), teams: Map(teamId->club), opensAt, locksAt (ISO), settled, meta }`.
- Entry readers return `{ userId, picks, tiebreak, made, total, complete, submittedAt, handle?, name?, isHouse? }`.
- `saveBracket({ picks, tiebreak })` (app/actions/bracket.js) -> `{ ok:true, picks, tiebreak, made, total, cleared:[slotIds] }`
  or `{ ok:false, reason: signed_out|closed|no_contest|locked|bad_picks|bad_tiebreak, line }`. A later pick whose team no
  longer reaches its slot is dropped and listed in `cleared`; an impossible first-round pick or unknown slot is refused.
  Tiebreak: both numbers or neither (null / blank = none yet).
- `bracketBoard(uid, contest, { leagueId })` -> `{ missing:true }` (404) or `{ locked, titleFinal, rows, you, perfectScore, field, scope, leagues, actual }`.
  row: `{ rank (null before lock), handle, isHouse, isYou, champion:{teamId,abbr,name,colors,eliminated}|null, points, maxLeft,
  complete, tiebreak:{champ,opp,total}|null, href|null, house, persona, personaName, method }`. Before the lock `champion`,
  `tiebreak` and `href` are null on every row but yours. Every bracket with at least one pick is a row (unpicked games score 0; a missing tiebreak loses every tie); `you` is your own entry either way
  (`made/total/complete/points/maxLeft/rank/champion/tiebreak/onBoard`).
- `entryView(viewerUid, contest, handle|'me')` -> `null` | `{ hidden:true, handle }` | `{ handle, isYou, isHouse, picks, tiebreak, complete, made, total, points, maxLeft, perSlot, champion, results, shape, ...houseMark }`.
- Flags: lib/bracketGame/flag.js `bracketCfpOn(env)`, `bracketCfpLobbyOn(env)`, `bracketAccess({ env, userId })`.
- Settle writes `contest_entries.ranks = { rank, of }` (null only for a bracket with no picks); `score`/`max_score` for every entry.
- 'bracket' joins LEAGUE_GAME_TYPES (GAME_PERIOD 'round'); (run, cfb) leagues alias to (bracket, cfb) in scope.js (GAME_ALIASES).
