# Handoff - droplet session Sun 6 Dec 2026 (CFP selection day), written ~23:40Z

## Main / live
- main f0895dc3 (#155), production READY. Today merged (all merge commits):
  #153 cfp-manual-fallback db839f34 · #154 cfp-status allow-list 43294c92 · #151 league types p2 606691b1
  · #156 158-guard fix f335416d · #152 join round-trip cb7bf532 · #155 YOUR BOARDS f0895dc3.
- PROD ledger: 158 applied 22:40Z (ck 25f004026c8d) and 159 league_join_attempts applied 23:40Z
  (ck 76dde5b736c2), both by crew-migrate via the Approvals card.

## CFP launch (Rd 1 Fri Dec 18 5:00 PM PT)
- Seeds 1-12 stored on PROD (team_records.playoff_seed, cfb 2026). Undo ~/undo/2026-12-06-cfp-seeds-2026-prod.jsonl.
- CFBD had NOT listed any CFP game as of 6 Dec; no CFP matches rows, so no Run round yet.
- cfb-advance: units installed from release faca1844, timer enabled (13:00Z daily). Opens Rd 1
  once the games are in matches. Journal: journalctl --user -u 'sportsvyn-cfb-advance@*' -o cat
- FALLBACK (Derik): if CFBD still lists no CFP game by Thu Dec 10 12:00 PT, insert the 11 games:
  node scripts/cfp-manual-schedule.mjs <games.json> --prod (dry) then --prod --apply, then
  DATABASE_URL="$PROD_DATABASE_URL" node scripts/cfb-postseason-import.mjs --prod --apply 2026.
  The games file was /tmp/claude-1000/.../scratchpad/cfp-games-2026.json; if the scratchpad is
  gone, rebuild it from docs/reports/2026-12-06-cfp-launch.md (kickoffs PT, sites, bowls).
  CFBD rows adopt the manual rows in place (lib/gridiron/manualAdopt.js).
- LOBBY + LISTING are now DURABLE in cfb-advance (CLAUDE.md, "CFP: the two daily checks"): a daily
  push/email from Thu Dec 10 12:00 PT while CFBD lists no CFP game (run the fallback by hand), and a
  push/email "CFP Rd 1 open - turn on RUN_CFP_LOBBY" when Rd 1 opens (the flag is flipped by hand).
  No session crons are needed.
- 262 (CFP TEST) wiped; undo ~/undo/2026-12-06-run-preview-wipe-262-prod.jsonl.
- 6 players given bdl_ncaaf ids; undo ~/undo/2026-12-06-bdl-ncaaf-6-prod.jsonl. All 12 pools OK.
- cfp-status allow-list: crew/cfp-status.allowlist.json, sha256 1563fa7b...f30 at 43294c92.
  Ops flags: run_fetches 25 counts robots.txt (17 hosts -> 34 fetches); SEC omitted (client-rendered);
  Iowa page 1.06 MB (stories at ~0.68 MB, inside the read cap).

## Held / open
- #159 run-board-lineups (tappable board rows -> Live lineup, hidden until kickoff, Your six link):
  CI green at c35ca227, WAITING ON DERIK'S OK. Merge pinned to that head (merge commit), then prod READY.
- The Bracket (CFP bracket game): BUILT, in PR #163 (branch bracket-cfp-screens), not yet merged.
  Spec docs/design/bracket-cfp.md; locked mocks docs/design/mocks/bracket-cfp/{BracketPick,BracketTree,
  BracketBoard}.dc.html (on the branch). Engine lib/bracketGame/, screens /bracket/cfp (+ /board, /how,
  /[handle]), cfb-advance hook, no migration. 10/20/40/80 = 280; ties by title total miss, then margin.
  DEV settle run: docs/reports/2026-12-07-bracket-dev-settle.md. Merges on Derik's OK at its pinned head.
  NOTHING LIVE: BRACKET_CFP and BRACKET_CFP_LOBBY are off on preview and production, so /bracket/cfp is
  admin-only (404 to readers) even after merge, until Derik says turn it on.
- #114 coins-drum-2: draft, held behind COINS.
- Pick-screen day chips are keyed by ET day but labelled in the viewer's zone (a game after 9 PM PT
  would sit under the next day's chip). Not hit by this CFP schedule.
- Flake: lib/mlb/advanceKick.test.mjs doubleheader test failed once in a full local run, passes alone.
- Carried: crewos local commit 1561e065; soul_refs PR (42fef494) held; AASA device tests;
  NFL TEST 264/263 settle + house RD2 refile + wipe; nfl-advance install in January (before Jan 16);
  stale worktrees (probe-expiry, league-scope, join-roundtrip, league-types-p2).

## Next step
Read the cfb-advance journal line (13:00Z and 20:05Z) until Rd 1 opens; act on its pushes.
