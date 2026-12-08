# Handoff - droplet session Tue 8 Dec 2026, written ~06:00Z

## Main / live (merge commits, production READY)
- #176 Play FEATURED mock B, #177 Bracket/Run kickoffs in PT, #178 multiple brackets + league settings,
  #179 JOIN-FIRST Part A (17865b0d), #181 league home standings use the league board (5b6e3e52),
  #182 bracket nudge/Play card read the player's best bracket, league-only included (9c5cd672).
- PROD migrations: 160 (03:25Z) and 161 bracket_placements (04:50Z), both by crew-migrate, ledger
  checksums = merged files. Contest 288: 4 brackets (3 house) all in the Sportsvyn contest; Derik's
  "My bracket" placed in leagues 1, 3, 4 (exactly the pre-161 visibility). Live board prints no
  "· My bracket" / house names.
- PROD signed-in check (Derik's one-time GO, throwaway example.invalid user + league): 5 OF 5, rename,
  primary, delete, league settings custom, entry chooser all OK; every row deleted, 0 left.
  Shots: docs/reports/shots-2026-12-08-prod-livecheck/ (untracked in the main checkout).

## QUEUE (Derik, in order)
1) BRACKET TIDY - builder on branch bracket-tidy (worktree sportsvyn-wt/tidy): Rename/Delete move into
   the switcher list; "Playing in"+CONTESTS -> one line "In N contests · Manage ›" (opens the contests
   sheet). Shots 390px -> merge on Derik's OK.
2) TEST-LEAGUE CLEANUP (PROD) - read-only list posted 8 Dec; WAITING for Derik's GO + which leagues.
   Owned by user 1: 1 Laces Out (crew, + theskry), 3 Silva Family (crew, + 3 house personas),
   4 Tester (crew, Derik only), 11 THE LONGEST YARD (fantasy, real members, Fantrax config 225 -
   NEVER delete; 2027 keeper import attaches to it). Member-only: 17 Keeper league, 18 Gogna Test
   (theskry's). Plan: one transaction; explicit deletes of bracket_placements, league_bracket_entries,
   league_bracket_settings, league_events, league_invites, league_members, league_removals,
   player_league_eliminations, player_league_games, survivor_pools by league_id, then player_leagues;
   draft_configs / run_back_of are SET NULL. Keep Sportsvyn-contest placements + all entries; recount 0.
   OWNER DELETE / LEAVE LEAGUE PR - builder on branch league-delete (worktree sportsvyn-wt/leaguedel):
   owner "Delete league" (typed-name confirm), member "Leave league", fantasy leagues not deletable,
   stale ?league= 404, entries survive. Shots 390px -> merge on Derik's OK.
3) PART B (The Run join-first) - MAPPING ONLY until Derik rules: builder on branch run-join-first
   (worktree sportsvyn-wt/runjoin) writes docs/reports/2026-12-08-run-join-first-mapping.md (today's
   six/burn storage, proposed tables + migration SQL, linked = pointer vs copy, burns on mid-round
   unlink, backfill of existing Run entries). Post it and STOP. Target live Tue Dec 15 (Rd 1 Fri Dec 18).
   Includes Part A audit #4 (crew/league joins land on the join step, both games).
4) Parked until after the Dec 18 lock: audit #3 (email audience/stats, /you, admin under-count
   league-only bracket players).

## CFP launch (unchanged)
- Bracket lock + Rd 1: Fri Dec 18 5:00 PM PT. From Thu Dec 10 12:00 PT the cfb-advance job pushes daily
  while CFBD lists no CFP games: manual fallback (CLAUDE.md "CFP: the two daily checks").
- On "turn on RUN_CFP_LOBBY": Vercel production + redeploy.

## Held / carried
- #162 dev/preview bind (not ours); #114 coins-drum-2 draft. nfl-advance units: install before Jan 16.
- Carried: crewos local commit 1561e065; soul_refs PR; AASA device tests; NFL TEST 264/263 settle,
  house RD2 refile, wipe. Merged worktrees safe to remove: featb, multibracket, joinfirst, standings,
  nudge, handoff8.

## Next step
Check the three builders' branches (committed / pushed / CI on head / shots) before trusting a report;
relay item 1 shots for OK; wait for Derik's GO on item 2's PROD delete; post Part B mapping and stop.
