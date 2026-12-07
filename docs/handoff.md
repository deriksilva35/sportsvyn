# Handoff - droplet session Mon 7 Dec 2026, written ~18:30Z

## Main / live
- main ef1a3940 (#168), production READY. Today merged (all merge commits, pinned heads):
  #164 cfb sync keeps seed e2e 2a65b199 · #166 Run CFP helmets 04ab310d · #163 The Bracket a0a2f780
  · #167 Pick'em fixture run-ids c234643f · #169 handoff 85170a82 · #168 cfp-status robots cache ef1a3940.
  (#159 run-board-lineups merged earlier, cc368c39.)
- CFP seeds 1-12 on PROD survived the hourly CFBD sync (#161 keepStoredSeed; #164 pins it end to end).

## CFP launch (Rd 1 Fri Dec 18 5:00 PM PT)
- CFBD still lists NO CFP game (cfb-advance: `cfbd cfp games 0`). From Thu Dec 10 12:00 PT the job
  pushes/emails daily; then run the manual fallback by hand (CLAUDE.md "CFP: the two daily checks";
  the 11 games are in docs/reports/2026-12-06-cfp-launch.md). When Rd 1 opens it pushes "turn on
  RUN_CFP_LOBBY" - flipped by hand in Vercel production + redeploy.
- The Bracket (#163) is MERGED but OFF: BRACKET_CFP / BRACKET_CFP_LOBBY are in no Vercel env, so
  /bracket/cfp is admin-only (404 to readers). Derik says when to turn it on. Spec
  docs/design/bracket-cfp.md, mocks docs/design/mocks/bracket-cfp/, DEV settle run
  docs/reports/2026-12-07-bracket-dev-settle.md. Open UI notes: long names truncate in the 390px
  tiebreak footer and board CHAMP column; tiebreak hint keeps its static "31 + 24 = 55"; before any
  final every bracket shares rank 1.

## Crew
- CREW INSTALLS GO ONLY THROUGH CrewOS INSTALL CARDS (CLAUDE.md): a merged change under crew/bin,
  crew/lib or crew/agents/*/SOUL.md -> the CrewOS filer files "Install N files for sportsvyn",
  Derik approves, replay installs. No hand install boxes, no file hashes. CrewOS-owned scripts
  (fixer-shell, git-ssh, sportsvyn-stats, shared project-bin names) are never installed from here.
- #168 cfp-status: robots.txt cached per host in ~/crew/cache/robots (24 h; errors `unknown` 1 h,
  never allow); cache hits don't count toward run_fetches 25; SUMMARY adds
  hosts_checked=N/M (M = hosts in scope this run) pages_fetched=N. Install via its card.

## CI
- The "ci" Neon branch (br-holy-math-aprgywm8) is shared by every PR run. A cancelled run skips its
  teardown; #167 makes lib/pickem fixtures per-run (fixtureMark) and sweeps a dead run's family at
  start, with a guard. Leftovers deleted 7 Dec under Derik's GO; undo
  ~/undo/2026-12-07-ci-pickem-leftovers-ci-branch.jsonl.

## Held / open
- #162 dev/preview servers bind 127.0.0.1 only: open (not this session's).
- #114 coins-drum-2: draft, held behind COINS.
- Pick-screen day chips are keyed by ET day but labelled in the viewer's zone. Not hit by this CFP schedule.
- Flake: lib/mlb/advanceKick.test.mjs doubleheader test failed once in a full local run, passes alone.
- Carried: crewos local commit 1561e065; soul_refs PR (42fef494) held; AASA device tests;
  NFL TEST 264/263 settle + house RD2 refile + wipe; nfl-advance install in January (before Jan 16).
- Stale worktrees under ~/projects/sportsvyn-wt (bscreens, runmark, pkfix, robots, hob, cic, plus the
  older probe-expiry, league-scope, join-roundtrip, league-types-p2): all merged; safe to remove.

## Next step
Read the cfb-advance journal line (13:00Z, 20:05Z) until CFBD lists the CFP games; act on its pushes.
