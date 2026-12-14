# Handoff - droplet session Tue 8 Dec 2026, written ~09:00Z

## Main / live (merge commits, production READY)
- #176 Play FEATURED B, #177 kickoffs in PT, #178 multiple brackets + league settings, #179 JOIN-FIRST
  Part A, #181 league standings use the league's scoring, #182 bracket nudge reads best bracket,
  #183 bracket page tidy (a6a5adf1), #185 owner Delete / member Leave league (7a7ae445),
  #186 The Run JOIN-FIRST Part B (697514b2).
- PROD migrations by crew-migrate, ledger checksum = merged file: 160, 161 bracket_placements,
  162 run_league_sixes (08:40Z; table + board/user indexes + 3 cascade FKs, 0 rows, NO backfill).
- Part B model: the Sportsvyn six = contest_entries; a league six = run_league_sixes row (linked
  pointer, or its own six + burn). Crews/leagues join-first: one-time "Also play this six in" sheet
  (default OFF), "In N contests · Manage ›", invite accept lands on the Run join step, board line
  "You're not in this round · Add your six ›". Empty opt-in rows never ranked or counted.
  joinedAt filter is a backstop only. Doc: docs/reports/2026-12-08-run-join-first-mapping.md.
- PROD test-league delete (Derik's GO): leagues 1, 3, 4, 17, 18 gone, 0 rows left each; undo
  docs/reports/2026-12-08-test-league-delete-undo.jsonl (184 rows, untracked - has members).
  KEPT 11 THE LONGEST YARD (fantasy, config 225) - NEVER delete. Derik's Sportsvyn placement intact.

## Held
- NFL TEST (264 RD 1, 263 RD 2): NO TEST ROUND IS WIPED until Derik says the test is done (Derik, 9 Dec;
  cancels the Dec 14 wipe). 264 was wiped 8 Dec by mistake and RESTORED 9 Dec from
  ~/undo/2026-12-08-run-preview-wipe-264-prod.jsonl (contest + 5 entries, same ids); RD 1 burns carry into RD 2.
  Still owed from Dec 1: house RD 2 clashes (Chalk 293: 4 RD 1 players, Homer 296: 4) - clear + refile.

## QUEUE
1) Thu Dec 10 12:00 PT: CFBD CFP listing check (cfb-advance pushes daily if none listed; manual
   fallback in CLAUDE.md "CFP: the two daily checks").
2) RUN_CFP_LOBBY=on in Vercel production + redeploy when the Rd 1 push arrives (Derik's word).
3) Deferred: creator auto-entry for a Run league (today they get the "Add your six" line); crew
   board / invite read cleanup beyond #186.
4) After the Dec 18 lock: follow-up #3 (email audience/stats, /you, admin under-count league-only
   bracket and Run players).
5) January: nfl-advance unit install before the Jan 16 Wild Card - through a CrewOS install card Derik
   approves, never by hand (no --install-units).

## CFP launch
- Bracket lock + Run Rd 1: Fri Dec 18 5:00 PM PT.

## Carried
- #162 dev/preview bind (not ours); #114 coins-drum-2 draft. nfl-advance units: install before Jan 16.
- crewos local commit 1561e065; soul_refs PR; AASA device tests. Merged worktrees safe to remove:
  featb, multibracket, joinfirst, standings, nudge, handoff8, handoff8b, tidy, leaguedel, runjoin.

## Next step
Read this, do NOT wipe TEST rounds, then watch Thu Dec 10's CFBD check.
