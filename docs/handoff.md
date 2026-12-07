# Handoff - droplet session Mon 7 Dec 2026, written ~00:15Z Dec 8

## Main / live
- Merged today (merge commits): #163/#164/#166/#167/#168/#169, #172 Bracket Picks|Bracket toggle,
  #173 Play FEATURED row (a7f144f3), #174 contest lock line in PT (748ead31, production READY).
- THE BRACKET · CFP IS LIVE: Vercel production BRACKET_CFP=on + BRACKET_CFP_LOBBY=on. RUN_CFP_LOBBY
  stays OFF until Rd 1 opens.
- #174: every contest lock line (Play chip, /bracket/cfp header, how-to, "finish before" nudge) reads
  "Fri Dec 18 · 5:00 PM PT" for everyone via lib/time/contestLock.js (zone guard kind LOCK). Checked
  live with no cookie. Round-1 game cards still show kickoffs in the reader's zone (ET with no cookie).
- Droplet release a7f144f3 (poller proof OK). #174 is web-only. cfb-advance: bracket exists, settle
  4/4, `cfbd cfp games 0`.

## CFP launch (Rd 1 + bracket lock Fri Dec 18 5:00 PM PT)
- From Thu Dec 10 12:00 PT the job pushes daily while CFBD lists none: run the manual fallback
  (CLAUDE.md "CFP: the two daily checks"; games in docs/reports/2026-12-06-cfp-launch.md).
- On "turn on RUN_CFP_LOBBY": set it in Vercel production and redeploy.

## NEXT (not started): The Bracket - multiple entries + league settings
Derik's ruling 7 Dec. Target live Fri Dec 11. Build for CFP; March reuses it. PR, merge on his OK.
1. Entries: up to 5 brackets per user per contest. Name 1-30 chars, trimmed, basic slur/profanity
   filter (the repo has none), unique per user. One PRIMARY (default: the first). Pick-screen switcher:
   "Chaos ▾  + New bracket", rename, delete before lock, set primary. Existing entries become #1 "My bracket".
2. Sportsvyn board: every bracket ranks, shown "handle · name". Only the primary counts for prizes
   later (flag it; nothing is paid now).
3. League settings (owner, /leagues/<id>/settings, bracket section): entries per member 1-5 (default 1).
   Scoring: Standard 10/20/40/80 | Upset bonus (standard + winner seed) | Seed x round | Flat 1 |
   Custom points per round. Tiebreak: title (total, then margin) | total | none. Editable until lock,
   frozen after. League board header shows the rules ("Upset bonus · 2 brackets each").
4. League entry: when joining, or any time before lock, a member picks which of their brackets count,
   up to the cap (default: primary). The league board scores them with the league's scoring.
5. House brackets: Sportsvyn board only, unchanged.
Tests: the 5-cap, name rules and filter, primary, league cap, each preset (custom too), frozen at
lock, league and Sportsvyn scoring differ on the same picks. Shots at 390px: switcher, new-bracket
name, league settings, league board with custom scoring. The migration needs Derik's review and an
Approvals card.
RECON (design proposal; confirm with Derik before building):
- contest_entries UNIQUE(contest_id,user_id) backs about 15 `ON CONFLICT (contest_id, user_id)` sites
  across 11 games. Code also deploys before the migration applies. Relaxing it breaks both.
- Proposal: a new bracket_entries table, unique (contest, user, lower(name)), plus a partial unique
  (contest, user) WHERE is_primary. Backfill it from the bracket's contest_entries.
  contest_entries keeps a mirror of the primary, which the featured chip, /my and prizes read.
  Code works without the table (single bracket) and adopts orphan rows, so the gap between merge and
  the Approvals card breaks nothing.
- league_bracket_settings(league, contest, max_entries, scoring_preset, round_points int[], tiebreak);
  league_bracket_entries(league, entry, user, contest). Next migration number: 160 (recheck on main).
- score() and rankEntries() take a points function (round, winner seed) and a tiebreak mode. Touches
  lib/bracketGame/{contest,save,settle,board}.js, app/bracket/cfp/load.js and fileBracketHouse.
  Tree links use ?b=<entryId>.

## Held / open
- #162 dev/preview 127.0.0.1 bind (not this session's); #114 coins-drum-2 draft, behind COINS.
- nfl-advance units: install in January, before Jan 16.
- Carried: crewos local commit 1561e065; soul_refs PR held; AASA device tests; NFL TEST 264/263 settle,
  house RD2 refile and wipe. Flake: lib/mlb/advanceKick doubleheader test (failed once).
- Merged worktrees under ~/projects/sportsvyn-wt are safe to remove.

## Next step
Confirm the bracket_entries design with Derik, then build NEXT. Keep reading cfb-advance (13:00Z, 20:05Z).
