# Handoff - droplet session Tue 8 Dec 2026, written ~04:30Z

## Main / live
- Merged today (merge commits, production READY): #176 Play FEATURED mock B (8b62a733, live white
  theme checked at 390px), #177 Bracket + Run kickoffs in PT, #178 multiple brackets + league
  settings (69937e94).
- Migration 160 (bracket_entries, league_bracket_settings, league_bracket_entries) APPLIED on PROD
  03:25Z by crew-migrate; ledger checksum = merged file. Contest 288: 4 single entries (3 house) all
  adopted as primary "My bracket", picks identical, 0 unconverted.
- NOT DONE: signed-in live check on PROD (switcher, + New bracket to 5, league settings). A sentinel
  PROD user/session/league was refused by the auto-mode classifier; asked Derik: check on his phone,
  or allow the sentinel. Signed-out checks pass (/bracket/cfp 200, board 200, ?b=1 404, /me 307).
- Live board currently prints "· My bracket" on every row incl. house: fixed in #179.

## Held: #179 JOIN-FIRST Part A (bracket), branch join-first, worktree sportsvyn-wt/joinfirst
- Head 44e07901 (shot-only commit over ba9c29bc, which was green + READY). Needs Derik's OK +
  approving review (migration 161_bracket_placements), then merge commit, then 161 Approvals card.
- Rule: a bracket counts only in contests its owner put it in; Sportsvyn contest = placement row with
  league_id NULL; caps Sportsvyn 5 / league maxEntries; frozen at lock; primary must be
  Sportsvyn-placed, only it mirrors to contest_entries. Backfill keeps today's boards.
- Screens: Join1 /bracket/cfp/join (and /bracket/cfp with no bracket), Join2 sheet after a save,
  Join3 /join?league=. Shots: docs/reports/shots-2026-12-09-join-first/ (1,2,3,3b,4,5) - sent.
- OPEN follow-ups (Derik to order): (1) league home standings (results.js) still read the Sportsvyn
  mirror score - league-only players show wrong/no points from Dec 19: fix before Dec 19;
  (2) league-only bracket doesn't clear the bracket nudge; (3) email audience/stats, /you, admin
  activity under-count league-only players; (4) crew joins land on league home, not Join3.
- CI note: a cancelled run left pid-unique orphans on the ci branch; leagueTypes.db/nbaOpener tests
  now clear their own stale sentinels.

## NEXT: JOIN-FIRST Part B - The Run (new PR after #179), target live Tue Dec 15 (Rd 1 opens Fri Dec 18)
Mock: docs/design/mocks/join-first/Join4.dc.html (on join-first branch).
5) One six per CONTEST per round; contest picker on Your six; per-league switch "Same six as my
   Sportsvyn contest" (linked: Sportsvyn edits apply) - off = independent league six. Joining a league
   offers "Add my six" (= linked) or "Pick a different six", + the "Also enter the Sportsvyn contest?"
   opt-in when coming from a league. Sportsvyn is never automatic.
6) BURN per contest entry; linked six shares the Sportsvyn burn while linked; unlinking copies the
   burn history at that moment and diverges after.
7) Lock per club as today, per contest entry. Existing Run sixes stay where they are (backfill).
Migration via Approvals card. Tests: no auto-add, opt-in paths, caps, linked vs unlinked, per-contest
burn, backfill. 390px shots per mock screen. Merge on Derik's OK.

## CFP launch (unchanged)
- From Thu Dec 10 12:00 PT the job pushes daily while CFBD lists no CFP games: manual fallback
  (CLAUDE.md "CFP: the two daily checks"). On "turn on RUN_CFP_LOBBY": Vercel production + redeploy.

## Held / carried
- #162 dev/preview bind (not ours); #114 coins-drum-2 draft. nfl-advance units: install before Jan 16.
- Carried: crewos local commit 1561e065; soul_refs PR; AASA device tests; NFL TEST 264/263 settle,
  house RD2 refile, wipe. Merged worktrees under ~/projects/sportsvyn-wt are safe to remove
  (featb, multibracket); keep joinfirst until #179 merges.

## Next step
Get Derik's OK on #179 -> merge -> 161 card -> verify ledger + placements on PROD. Then build Part B.
