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
- NFL TEST RD 1 (264) wiped on PROD (5 entries, 3 house; undo ~/undo/2026-12-08-run-preview-wipe-264-prod.jsonl).

## Held
- NFL TEST RD 2 (263): Derik's GO to wipe, but run-preview-wipe REFUSES an unsettled round (3 house
  entries, plays Dec 10-14). Ask Derik: wait to settle after PIT@JAX (Dec 14) then wipe, or add a
  --unsettled override (small PR) and wipe now.

## QUEUE
1) Thu Dec 10 12:00 PT: CFBD CFP listing check (cfb-advance pushes daily if none listed; manual
   fallback in CLAUDE.md "CFP: the two daily checks").
2) RUN_CFP_LOBBY=on in Vercel production + redeploy when the Rd 1 push arrives (Derik's word).
3) Deferred: creator auto-entry for a Run league (today they get the "Add your six" line); crew
   board / invite read cleanup beyond #186.
4) After the Dec 18 lock: follow-up #3 (email audience/stats, /you, admin under-count league-only
   bracket and Run players).

## CFP launch
- Bracket lock + Run Rd 1: Fri Dec 18 5:00 PM PT.

## Carried
- #162 dev/preview bind (not ours); #114 coins-drum-2 draft. nfl-advance units: install before Jan 16.
- crewos local commit 1561e065; soul_refs PR; AASA device tests. Merged worktrees safe to remove:
  featb, multibracket, joinfirst, standings, nudge, handoff8, handoff8b, tidy, leaguedel, runjoin.

## Next step
Read this, ask Derik the 263 question, then watch Thu Dec 10's CFBD check.
