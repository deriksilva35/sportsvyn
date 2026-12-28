# Crew log - one line per crew action, newest last
- 2026-10-22 thu-3: CI skips the suite for docs-only changes (docs/**, crew/README.md, root *.md); the required check "SPORTSVŶN test suite" still reports, as a one-step pass on ubuntu-latest. Everything else, crew/bin and crew/lib included, runs the full suite.
- 2026-10-22 thu-3 proof: this docs-only PR (docs/CREW-LOG.md only) took the skip path of "SPORTSVŶN test suite".
- 2026-10-22 thu-3 follow-up: crew/agents/**, crew/project.yaml and crew/NOTES.md now count as docs for the CI suite skip (crew/bin/** and crew/lib/** stay code); proved by the crew/agents/README.md PR.
- 2026-10-22 crew/ made canonical; Drive archived (CrewOS adapter spec 3a)
- 2026-10-22 crew day-1 fixes: Watcher v1.5.2, Data Keeper v1.5.1, Fixer v1.5.1, project.yaml v1.5.3
- 2026-10-22 fri-2: any file a test reads is code to CI; crew/README.md and 7 docs/ files the tests read left the docs-only list; lib/testing/ciDocsOnly.test.mjs guards it.
- 2026-10-24 sat-1: provider-health reads provider_errors_v (a 401/403 within 15 min = stale, stalest=cfbd:scoreboard:401); rule G6 frozen live game on live_matches_v; the poller stamps metadata.live_changed_at and records provider_error in sync_runs. Run crew-reader-grants on PROD to create the views.
- 2026-10-26 mon-4: docs/context.md crew section refreshed to the live state (Fixer, Watcher, Data Keeper live; repo canonical).
CREW-LOG sportsvyn-watcher nightly run 0fac6820-7c6b-422e-90c7-34c6d46ed805: 0 new tickets, 2 deduped, partial scan (vercel timeouts, G1-G5 not evaluated)
CREW-LOG watcher 09:00 open: 2 known tickets evidence-appended, 0 new, partial scan
2026-10-26 · Watcher · no log line · run 9954fe18
CREW-LOG watcher board-open: ad8dcfb clean, 0 app/vercel errors, locks_in:118, no new tickets
CREW-LOG sportsvyn-watcher deploy-changed: app 0 vercel 0 deploy BUILDING, board locks_in:19, no new tickets
CREW-LOG watcher 16:00 PT board-prelock: 3 scripts clean, board-state no SUMMARY, G1-G5 unverified
CREW-LOG sportsvyn-watcher deploy-changed dpl_AoF8Aq6sf6wtt1HqSU5Qne1KFkEW clean; 0 new tickets; partial scan
CREW-LOG watcher nightly dcf9a8bc: 0 new tickets, 2 deduped, partial scan
2026-10-26 · Watcher · no log line · run 076ea497
2026-10-26 · Watcher · no log line · run 35934854
2026-10-26 · Watcher · no log line · run fa933927
2026-10-26 · Watcher · no log line · run 734d7392
CREW-LOG sportsvyn-watcher done hits=1 tickets=8b0dc772 deploy=dpl_FnBin5StSFq2TWH8WdZ7S3a9ZDZU
CREW-LOG nightly sportsvyn-watcher: 0 new hits, 2 deduped, partial scan G1-G5
CREW-LOG nightly 2026-10-27 deploy dpl_DhjBdj6p READY bde529d clean; app/vercel errors 0; providers ok except injuries (16dfae18); cost pace unknown
CREW-LOG watcher board-open 09:01 PT: app 0, 5xx 0, deploy bde529d clean, board open, G1-G5 not evaluated, no tickets
CREW-LOG sportsvyn-watcher prelock run 7261a3dd-f009-4fd5-bb34-f32e24799f4d: app-errors ok, vercel-errors ok, latest-deploy READY dpl_DhjBdj6p, board-state locks_in:118, no tickets
CREW-LOG 2026-10-27 15:40 PT sportsvyn-watcher deploy-changed dpl_B1gh a6595c7 clean; partial scan
CREW-LOG sportsvyn-watcher c0d52c37-51d2-400b-97cb-a526b567f6d4: app/vercel clean, deploy a6595c7 clean, provider injuries stale (16dfae18), board-state no SUMMARY (21986e4a), G1-G5 skipped
CREW-LOG sportsvyn-watcher cron nightly: 0 hits, app 0, 5xx 0, providers ok, deploy dpl_B1ghe clean, partial scan noted
CREW-LOG board-open 09:00 PT: 4 scripts ok, G1-G5 skipped (partial), 0 new tickets
CREW-LOG sportsvyn-watcher cron: 7 scripts ok, 0 hits, board open (SETUP 21986e4a evidence appended), partial scan G1-G5
CREW-LOG sportsvyn-watcher deploy-changed dpl_BdJBr6QMxqEv5j4BUrvCu1Q8d1mn clean; board open; partial scan (G1-G5 skipped)
CREW-LOG 2026-10-28 11:41 PT watcher deploy-changed run 0bc9360f-2e7a-4276-bdfc-62c20ac84a04: latest-deploy dpl_4exPc...(READY) clean; app-errors 0; vercel-errors 0; board open; G1-G5 not evaluated (no reader access) partial scan; 0 tickets
CREW-LOG deploy-changed run 153ecdab: 0 errors, 0 5xx, deploy READY, board open, G1-G5 skipped (partial)
CREW-LOG sportsvyn-watcher deploy-changed clean dpl_CwL8 board open
CREW-LOG watcher deploy-changed: app 0 err, vercel 0 5xx, G1-G6 clean, board open, no tickets
CREW-LOG sportsvyn-watcher board-prelock locks_in=119 deploy=dpl_CwL8 hits=0 STATUS=done
CREW-LOG deploy-changed dpl_Fbaq3vfw7sVZXmEnb5reAQmviQNc: app/vercel clean, game-watch setup ticket
CREW-LOG watcher board-prelock 16:00 PT: 4 scripts ok, G1-G6 clean, 0 tickets, locks_in:58
2026-10-28 · Watcher · 5 scripts, G1-G6 quiet · runs 114db0ab
2026-10-28 · Watcher · 8 scripts, G1 hit ORL@TOR still scheduled, ticketed · runs 15ceb37b
2026-10-28 · Watcher · 4 scripts + game-watch, G1-G6 quiet · runs d3c59703
2026-10-28 · Watcher · 5 triggered checks, G1-G6 quiet · runs 0eb930c0
2026-10-29 · Watcher · 7 scripts, G1-G6 quiet, board open · runs 5be04e7c
2026-10-29 · Watcher · 5 scripts, G1-G6 quiet · runs eb19fe1e
2026-10-29 · Watcher · 5 scripts, G1-G6 quiet · runs 7068b00a
2026-10-29 · Watcher · 5 scripts, G1-G6 quiet · runs 8ea6cb27
2026-10-26 · Data Keeper · no log line · run 85d58df8
CREW-LOG data-keeper 2026-10-27 job=daily-season-backfill-2000-2001 would_change=1119 dedupe=skip
CREW-LOG daily-season-backfill-2000-2001 dup-skipped vs approved 57e9a74b
CREW-LOG data-keeper 2026-10-29 daily-season-backfill-2000-2001 dup-skipped
2026-10-29 · Watcher · deploy d19ce47 clean, G1-G6 quiet · runs d62e411c
trigger=manual trigger_reason=run_now; app-errors, vercel-errors, latest-deploy, board-state, game-watch all clean (SUMMARY ok); board open; deploy dpl_HAkw... READY d19ce47; G1-G6 ok; no tickets; nightly PROVIDER/COST not run (manual trigger); log_line: 2026-10-29 · Watcher · triggered scan clean, board open, no tickets · runs 3f81eb6d
2026-10-29 · Watcher · deploy 03f76e2 clean; app/vercel 0 errors; G1-G6 clean · runs b47619fa
2026-10-29 · Watcher · manual run: app 0 errors, 5xx 0, deploy 03f76e2 clean, G1-G6 0, board open · runs 43cac0ff
2026-10-29 · Watcher · deploy run clean: app/vercel 0 errors, G1-G6 clear, board open · runs 0e517d57
2026-10-29 · Watcher · pre-lock (locks_in:119): deploy e6c7b0c clean, app/vercel errors 0, G1-G6 clean · runs 4bd095a8
2026-10-29 · Watcher · manual run: 4 scripts + game-watch clean, locks_in 42m, no tickets · runs cba9ceb9
2026-10-29 · Watcher · pre-lock board run, all triggered rules clean, no tickets · runs e4767294
CREW-LOG data-keeper 2026-10-30 daily-season-backfill-2000-2001 would_change=1119 dup-skip 57e9a74b
2026-10-30 · Watcher · nightly: app/vercel errors 0, G1-G6 clean, deploy e6c7b0c clean, providers ok · runs 5fee14e6
2026-10-30 · Watcher · Board-open 09:00 scan clean: app/vercel errors 0, deploy e6c7b0c clean, G1-G6 all 0, no new tickets · runs 1c84c8db
2026-10-30 · Watcher · deploy dpl_5EyPge5XNW1 clean, app/vercel 0 errors, G1-G6 clean, no tickets · runs 359e794d
2026-10-30 · Watcher · deploy dpl_2jogFi clean; app/vercel/game-watch no hits · runs 4725d307
2026-10-30 · Watcher · pre-lock board run (locks_in:119): app/vercel errors 0, deploy dpl_2jogFiPg READY, G1-G6 clean · runs 7976e63d
2026-10-30 · Watcher · deploy 9e6abb1 clean; app/vercel errors 0; G1-G6 clear; board locks in 109m · runs 2058b7a7
2026-10-30 · Watcher · board pre-lock (locks_in:118), 0 hits across app-errors, vercel-errors, G1-G6, deploy clean · runs b6ba3c29
CREW-LOG data-keeper daily-season-backfill-2000-2001 dry-run ok would_change=1119 dup-skip 57e9a74b
2026-10-31 · Watcher · nightly: 8 checks ran, EPL match 24683 frozen 31 min filed (86ac6b2b) · runs e8f3d69a
2026-10-31 · Watcher · board-open: EPL G6 5 matches frozen at HT, filed c6b8f12f · runs 54b7c2a5
2026-10-31 · Watcher · pre-lock board run clean: G1-G6 zero hits, 0 errors, no new deploy · runs dfb36029
2026-10-31 · Watcher · board run: 19 live CFB matches frozen 106-181 min (G6), filed 83d3faf1; app/vercel clean · runs 767d0d20
2026-10-31 · Watcher · board prelock 119m; G6 16 cfb frozen dedupe 83d3faf1; no new tickets · runs 20267484
2026-10-31 · Watcher · deploy dpl_EoRPKK clean; G1 NBA 10-31 games unflipped, ticketed · runs e54c344d
2026-10-31 · Watcher · deploy-changed: G1 OKC-HOU still scheduled, deduped 0cc9b2f0; app/vercel clean · runs e8695c49
2026-10-31 · Watcher · deploy 0038930 clean; app/vercel errors 0; G1-G6 clean · runs 7aed3908
CREW-LOG data-keeper 2026-11-01 daily-season-backfill-2000-2001 ok would_change=1119 dup-skip
2026-11-01 · Watcher · nightly: 8 scripts ok, 0 hits, no new tickets · runs 83af19d3
2026-11-01 · Watcher · board-open: G6 EPL 24691 frozen 32m filed; app/vercel clean · runs 6a8fce16
2026-11-01 · Watcher · prelock 119m: app, vercel, G1-G6 clean; no new tickets · runs 1ba61d95
2026-11-01 · Watcher · board run: G1 hit on 2 NBA 11-01 games (ticket 9ca94186-7764-4edb-9eb1-8ee14e2b48e1), app/vercel/deploy clean · runs 7d288701
2026-11-01 · Watcher · G1 still-scheduled regression on 11-01 NBA games, deduped to 9ca94186 · runs c394981d
2026-11-01 · Watcher · deploy 60fad9f clean: app/vercel errors 0, G1-G6 clear, board open · runs ed836765
CREW-LOG data-keeper daily-season-backfill-2000-2001 dry-run exit=0 would_change=1119 dup-skipped
2026-11-02 · Watcher · G4 unsettled boards 143 + 145 filed; app/5xx clean; providers ok · runs f7982282
2026-11-02 · Watcher · board-open scan clean; G1-G7 0, app/vercel 0, deploy unchanged · runs 3026ad08
2026-11-02 · Watcher · pre-lock run (locks_in 119m): app, vercel, deploy, G1-G7 clean · runs 1bf372d9
2026-11-02 · Watcher · pre-lock check (locks in 119 min): 0 errors, 0 5xx, G1-G7 clean, no tickets · runs 1157c16d
CREW-LOG data-keeper 2026-11-03 daily-season-backfill-2000-2001 would_change=1119 dup-skip 57e9a74b
2026-11-03 · Watcher · nightly clean: G1-G7, app/vercel errors 0, deploy dpl_2Hv unchanged, providers 4/4 ok, Vercel budget unset · runs 8b45a60d
2026-11-03 · Watcher · deploy dpl_AhibE2oT clean; app/vercel errors 0; G1-G7 ok; board open · runs fdb617d2
2026-11-03 · Watcher · board open 09:00 PT: app/vercel errors 0, G1-G7 clean, no ticket · runs 6cc24c69
2026-11-03 · Watcher · deploy dpl_4YXFitz clean; app/vercel errors 0; G1-G7 clear; board open · runs 5ddf8382
2026-11-03 · Watcher · board-open run: 1 ticket (G4 contest 118 unsettled); app/vercel errors 0 · runs c583a388
2026-11-03 · Watcher · deploy dpl_2CaBeM3 clean; G4 contest 118 deduped to 038aaded · runs c2c7fcb6
SUMMARY data-keeper status=ok job=daily-season-backfill-2000-2001 rows_before=0 rows_after=1119 would_change=1119 dry_run=/home/crew-sportsvyn/crew/data/2026-11-04-daily-season-backfill-2000-2001.txt
2026-11-04 · Watcher · nightly clean: errors 0, G1-G7 clear, providers ok, Vercel pace unknown · runs 88478c82
2026-11-04 · Watcher · board-open 09:00 scan clean, 0 hits · runs 3735e4fe
2026-11-04 · Watcher · pre-lock run, locks_in:119, deploy unchanged, G1-G7 clean, 0 errors, no tickets · runs 1f14f667
2026-11-04 · Watcher · pre-lock board run, 0 hits (G1-G7 clean, errors 0, deploy unchanged) · runs 83f195b1
2026-11-05 · Data Keeper · no log line · run 96d94963
2026-11-05 · Watcher · nightly clean: 8 scripts ran, no hits; C1 cost unjudged (billing timeout) · runs a6a80030
2026-11-05 · Watcher · Board open 09:00: deploy, app errors, 5xx, G1-G7 all clean; no tickets · runs ffae9288
2026-11-05 · Watcher · deploy 18c384b clean; app/vercel 0 errors; G1-G7 clean · runs 2103f10a
2026-11-05 · Watcher · board-open run: deploy 18c384b clean, app/5xx 0, G1-G7 clear, no tickets · runs 02eebb66
2026-11-05 · Watcher · board pre-lock check (locks_in 114m): 0 errors, 0 5xx, deploy clean, G1-G7 clear · runs 42f1d209
2026-11-05 · Watcher · pre-lock board scan clean (locks_in 39m, 0 hits) · runs dd81b157
CREW-LOG data-keeper 2026-11-06 daily-season-backfill-2000-2001 dry-run ok; dup of approved 57e9a74b; no new deliverable
2026-11-06 · Watcher · nightly clean: 8 scripts ok, G1-G7 clean, no tickets · runs ef185f6e
2026-11-06 · Watcher · board-open run: app/vercel errors clean, deploy dpl_8X3H unchanged, G1-G7 clean · runs 0a42b017
2026-11-06 · Watcher · board pre-lock 119m: app/vercel/deploy/G1-G7 clean, no tickets · runs 226e3999
2026-11-06 · Watcher · board pre-lock run, 5 scripts clean, no tickets · runs 5a832160
CREW-LOG daily-season-backfill-2000-2001 exit=0 would_change=1119 deliverable=d24f20ec
2026-11-07 · Watcher · no log line · run beb1c150
2026-11-07 · Watcher · board open: app/vercel errors 0, deploy dpl_8X3H clean, G1-G7 clean · runs 3bebf429
2026-11-07 · Watcher · pre-lock board scan clean (G1-G7 0, errors 0, 5xx 0, deploy unchanged) · runs d60ffcd7
2026-11-07 · Watcher · board open 15:00 PT, scripts clean, no hits · runs 8672f5bb
2026-11-07 · Watcher · board pre-lock (locks in 119m); app, Vercel, deploy, G1-G7 clean · runs ca832e64
2026-11-07 · Watcher · deploy dpl_7B9K clean; app/vercel errors 0; G1-G7 no hits; locks_in:68 · runs 88539f2f
CREW-LOG daily-season-backfill-2000-2001 dup-skip 1119
2026-11-08 · Watcher · nightly clean: 0 app/5xx errors, G1-G7 clean, providers ok, deploy 1dd7296 clean, cost pace unknown · runs 25bbba03
2026-11-08 · Watcher · board pre-lock 119m: G6 frozen EPL x4 filed c6aeb59c; app/vercel/deploy clean · runs a15ff14c
2026-11-08 · Watcher · board run: G6 EPL 40337 frozen 31m appended to c6aeb59c; app/vercel clean · runs 5d9cb02a
2026-11-08 · Watcher · pre-lock 119m: app, vercel, deploy, G1-G7 clean; no tickets · runs 1c586982
2026-11-08 · Watcher · board open, 0 hits: app, vercel, deploy, G1-G7 clean · runs 1b096136
CREW-LOG data-keeper daily-season-backfill-2000-2001 would_change=1119 dup-skipped
2026-11-09 · Watcher · nightly clean: 0 errors, 0 5xx, G1-G7 clean, providers ok, no tickets · runs 2181c1cd
2026-11-09 · Watcher · board-open 09:00: app/vercel errors 0, deploy dpl_5jeP READY clean, G1-G7 clean, no tickets · runs 6ce5ac6a
2026-11-09 · Watcher · deploy dpl_8c7R clean; app/vercel errors 0; G1-G7 clear; board open · runs bdd703cb
2026-11-09 · Watcher · deploy dpl_12GT4 clean; app/vercel errors 0; G1-G7 clean; board open · runs b2cfbc24
2026-11-09 · Watcher · deploy 74d0a03 clean; G1-G7 0 hits; board open · runs 2bf0ac2c
2026-11-09 · Watcher · pre-lock (locks in 119m): app, 5xx, deploy, G1-G7 all clean · runs 95668193
2026-11-09 · Watcher · pre-lock 73m: deploy 74d0a03 unchanged, errors 0, 5xx 0, G1-G7 clean, no tickets · runs d453ec1f
CREW-LOG data-keeper run=50f3a0c5-3a5c-4bad-bebb-f749596df314 job=daily-season-backfill-2000-2001 would_change=1119 dedupe=d24f20ec
2026-11-10 · Watcher · nightly clean: 8 scripts ok, no rule hits, no tickets · runs e34abcbb
2026-11-10 · Watcher · board-open run: 4 scripts ok, G1-G7 clean, no tickets · runs 7858aa35
2026-11-10 · Watcher · board pre-lock run, 0 hits (locks_in:118, deploy READY 74d0a03) · runs 0ccf6652
2026-11-10 · Watcher · pre-lock locks_in:119, all rules clean, no tickets · runs 5246f7d5
CREW-LOG daily-season-backfill-2000-2001 dup-skipped; d24f20ec approved 2026-11-07 not applied
2026-11-11 · Watcher · Nightly: 0 hits across G1-G7, 5xx, app errors, deploy, provider, retention; no tickets · runs ad9bb1d7
2026-11-11 · Watcher · board-open run clean: app/vercel errors 0, G1-G7 clear, deploy dpl_Fi3i READY · runs 608dea6b
2026-11-11 · Watcher · board pre-lock 119 min; app/vercel/deploy/G1-G7 clean · runs 2fa7df42
2026-11-11 · Watcher · Pre-lock check clean; no errors, 5xx or game issues, latest deploy was canceled and not ticketed · runs e1b520d2
CREW-LOG data-keeper daily-season-backfill-2000-2001 dry-run ok, 1119 would change
2026-11-12 · Watcher · Nightly scan clean: 8 scripts ok, G1-G7 quiet, no tickets · runs 986653d6
2026-11-12 · Watcher · board open scan clean, no tickets · runs 18d6b18c
2026-11-12 · Watcher · pre-lock check (locks in 119 min): app, site, games and deploy all clean · runs 7b4a0c0c
2026-11-12 · Watcher · Pre-lock check clean: no app or 5xx errors, all game rules clear, no ticket · runs e4e44996
2026-11-13 · Data Keeper · no log line · run d7917bd0
2026-11-13 · Watcher · Nightly clean: scripts ok, no rule fired, no tickets · runs 1f28c16c
2026-11-13 · Watcher · Board open 9am: app errors, 5xx and game rules G1-G7 clean; latest deploy canceled (no rule) · runs 11899684
2026-11-13 · Watcher · Pre-lock check clean: no errors, 5xx, or game freezes; 118 min to lock · runs 7f581302
2026-11-13 · Watcher · Pre-lock check clean; no errors, no game or deploy issues · runs 22a11b97
CREW-LOG daily-season-backfill-2000-2001 dry-run identical; dup-skipped
2026-11-14 · Watcher · Nightly clean: no errors, 5xx, or game rule hits; no new tickets · runs 183698ae
2026-11-14 · Watcher · Board open, all scripts clean, no tickets · runs af895b81
2026-11-14 · Watcher · Pre-lock check: 0 errors, 0 5xx, G1-G7 all clean; no ticket · runs d4e573b0
2026-11-14 · Watcher · Pre-lock check clean; scores, errors and the site looked normal · runs fe9412d8
CREW-LOG daily-season-backfill-2000-2001 dry-run: would_change=1119 rows_before=0 rows_after=1119; dup of approved 60919d73, not re-filed; Derik to apply by hand
2026-11-15 · Watcher · Nightly clean: scripts ok, no tickets, retention overdue noted · runs bd80c726
2026-11-15 · Watcher · Pre-lock check clean; scores, boards and site normal; no tickets · runs ac599079
2026-11-15 · Watcher · Board-open run: all triggered checks clean, no tickets · runs fa032038
2026-11-15 · Watcher · Pre-lock board run: app errors, 5xx, deploy and G1-G7 all clean; no tickets · runs 8c1ec565
CREW-LOG daily-season-backfill-2000-2001 dry-run exit=0 would_change=1119 dedupe=60919d73
2026-11-16 · Watcher · Nightly: board open, 7 game rules clean, providers fresh, 0 app/5xx errors, no tickets · runs f576cad2
2026-11-16 · Watcher · Board open; apps, site and all games clean, nothing filed · runs d156fcb2
2026-11-16 · Watcher · pre-lock board run, 0 errors, 0 5xx, G1-G7 clean, no tickets · runs a767f867
2026-11-16 · Watcher · Pre-lock board check (locks in 74 min): all clean, no tickets · runs 9577f2e1
CREW-LOG data-keeper run done: 2000-2001 identical dup of 60919d73
2026-11-17 · Watcher · Nightly clean: 8 scripts ran, no rule fired, no tickets · runs ccb45675
2026-11-17 · Watcher · Board open, 60-min app and Vercel errors zero, games G1-G7 clean, no new tickets · runs bef9d5d9
2026-11-17 · Watcher · Pre-lock check clean; scores, boards and the site looked normal · runs b6a1093d
2026-11-17 · Watcher · Pre-lock board run: app errors, 5xx, deploy and games G1-G7 all clean · runs 6226eb48
CREW-LOG data-keeper 2026-11-18 dup-skipped 60919d73 approved not applied
2026-11-18 · Watcher · Nightly scan clean; no hits; Vercel billing read timed out · runs 91765833
2026-11-18 · Watcher · Board open; app and Vercel errors clean, game-watch G1-G7 clean, no new tickets · runs 55ea78a9
2026-11-18 · Watcher · pre-lock check clean, no errors or game issues · runs d929aa71
2026-11-18 · Watcher · Pre-lock board run, all quiet; no tickets · runs d4ddf055
2026-11-19 · Data Keeper · no log line · run 6d9aeddc
2026-11-19 · Watcher · Nightly clean: no errors, no 5xx, games G1-G7 all 0, providers and boards normal · runs 21ebb32a
2026-11-19 · Watcher · Board-open check clean; no tickets · runs ab2a0b0a
2026-11-19 · Watcher · Pre-lock check (locks in 119 min): errors, deploys and games all clean, no tickets · runs 6ef0bb9d
CREW-LOG daily-season-backfill-2000-2001 dup-skipped of 60919d73
2026-11-20 · Watcher · Nightly scan clean; Vercel billing check timed out, cost pace unknown · runs d61e7593
2026-11-20 · Watcher · Board open; app, Vercel, deploy and G1-G7 game checks clean, no tickets · runs 6ce4d09a
2026-11-20 · Watcher · Pre-lock board check clean; no errors, deploy or game issues · runs 15f5ba30
2026-11-20 · Watcher · Pre-lock check clean; scores, site and deploy all normal · runs ac36bbc8
CREW-LOG dry-run ok; 1119 rows would change; 60919d73 still approved-not-applied; no dup filed
2026-11-21 · Watcher · Nightly: one live ticket, EPL match 24708 frozen 91 min · runs f6015376
2026-11-21 · Watcher · 5 EPL matches frozen at half-time; ticketed 681b0ba3 · runs e99c8410
2026-11-21 · Watcher · Board-open scan clean: app errors, 5xx, game rules G1-G7 all quiet · runs e7b11734
2026-11-21 · Watcher · pre-lock check clean, no hits, no tickets · runs 8b9dd7f2
2026-11-22 · Data Keeper · no log line · run f77c58ee
2026-11-22 · Watcher · nightly: no app or 5xx errors, G1-G7 clean, BDL MLB 401 ticketed · runs 42adc205
2026-11-22 · Watcher · Board open; G6 frozen EPL match 40346 ticketed, rest clean · runs 9a15d2aa
2026-11-22 · Watcher · Pre-lock board run, 119 min to lock; app, Vercel, deploy and G1-G7 clean · runs b324a0a1
2026-11-22 · Watcher · Board open; 4 checks clean, no hits · runs c79c8773
2026-11-22 · Watcher · pre-lock check (119 min): app errors, Vercel 5xx, deploy and game rules all clean · runs 8c56c15a
CREW-LOG data-keeper ok job=daily-season-backfill-2000-2001 would_change=1119 dup=60919d73
2026-11-23 · Watcher · Nightly: scores and site clean; one data feed still failing on baseball plays, already ticketed · runs 5b407bde
2026-11-23 · Watcher · Board open; app, Vercel, deploy and G1-G7 checks all clean · runs ee71a86a
2026-11-23 · Watcher · pre-lock check (locks in 119 min): all clean, no tickets · runs 22b44d66
2026-11-23 · Watcher · G6 frozen EPL 40347 ticketed; rest of scan clean · runs 148d73bd
2026-11-24 · Data Keeper · no log line · run c34af355
2026-11-24 · Watcher · nightly: provider 401 on bdl MLB persists, already ticketed; games, app and Vercel clean · runs 4d13fa7a
2026-11-24 · Watcher · Board open; 5 scripts clean, no hits · runs 838e2c9a
2026-11-24 · Watcher · 1 game-watch G4 hit (contest 170 board unsettled), ticketed soon; no site errors; deploy clean · runs f6502478
2026-11-24 · Watcher · Pre-lock board check (119 min to lock): no errors, no deploy regressions, game rules G1-G7 clean · runs f01ab868
CREW-LOG data-keeper 2026-11-25 ok 1119 rows, dup of open 60919d73
2026-11-25 · Watcher · nightly: app/vercel errors clean, G1-G7 clean, BDL MLB 401 still open (evidence added) · runs 50effab6
2026-11-25 · Watcher · board-open scan clean: app/vercel errors 0, deploy canceled no hit, G1-G7 clean · runs cda3d2ea
2026-11-25 · Watcher · Pre-lock check clean: scores, site and deploy looked normal · runs 4555fb54
2026-11-25 · Watcher · Pre-lock board check clean; no problems found · runs 715e2e9b
CREW-LOG daily-season-backfill-2000-2001 ok would_change=1119 dedupe=60919d73
2026-11-26 · Watcher · nightly: 7 scans clean, BDL MLB 401 still open (existing ticket) · runs ce4a2124
2026-11-26 · Watcher · Pre-lock check: boards lock in 119 min, all scans clean, no tickets · runs 6614365f
2026-11-26 · Watcher · pre-lock board run, all checks clean; no tickets · runs edc51c01
2026-11-26 · Watcher · Board-open check clean: scripts ok, no hits · runs a3f419ac
CREW-LOG daily-season-backfill-2000-2001 dup-skipped; 1119 would change; exit 0
2026-11-27 · Watcher · nightly: app/vercel errors 0, games G1-G7 clean, BDL MLB feed still 401 (ticket 32e3d098 updated) · runs 61343439
2026-11-27 · Watcher · Board-open run: scripts clean, no rule fired, no ticket · runs 427f5f8c
2026-11-27 · Watcher · board pre-lock run: 4 scripts + game-watch clean, no tickets · runs 3fd767e0
2026-11-27 · Watcher · pre-lock check (locks in 119 min): all scripts clean, no tickets · runs 84c8b78a
CREW-LOG data-keeper dry-run daily-season-backfill-2000-2001 ok would_change=1119
2026-11-28 · Watcher · nightly: 1 regression (BDL MLB 401, ticket open), app/vercel/game clean, partial cost pace · runs 6763c736
2026-11-28 · Watcher · Board-open run: app errors, Vercel 5xx and games G1-G7 clean; no tickets · runs 84aae1ed
2026-11-28 · Watcher · Pre-lock check clean; scores, boards and site looked normal · runs cccc2f8c
2026-11-28 · Watcher · Board-open run: scripts clean, no hits, games G1-G7 clean · runs 260f0cac
2026-11-28 · Watcher · pre-lock board check clean; app, Vercel 5xx and G1-G7 all zero · runs 4ab3175d
2026-11-29 · Data Keeper · no log line · run 07960762
2026-11-29 · Watcher · Nightly clean except BDL MLB 401 already ticketed; no new tickets · runs 4635757a
2026-11-29 · Watcher · 4 live EPL matches frozen 26 min, ticketed; rest clean · runs d20ae80b
2026-11-29 · Watcher · board open: 1 live EPL match frozen 31 min, ticketed; other checks clean · runs 16f95a1d
2026-11-29 · Watcher · Pre-lock check (locks in 119 min): game, app and deploy checks clean; no tickets · runs 0b2b93f2
2026-11-29 · Watcher · Board-open check clean: app errors, 5xx, deploy and games all quiet · runs d6e04f3f
CREW-LOG daily-season-backfill-2000-2001 dry-run ok, dup of 60919d73
2026-11-30 · Watcher · Nightly clean on scores, errors and site; BDL MLB feed still 401, already ticketed · runs 352766eb
2026-11-30 · Watcher · Board open, all rules clean; no tickets · runs fe8877b9
2026-11-30 · Watcher · deploy ba87dc9 scanned clean, board open, no games flagged · runs 8f7a4f68
2026-11-30 · Watcher · deploy run: app errors, Vercel 5xx and game rules G1-G7 all clean; no tickets · runs 68da2863
2026-11-30 · Watcher · Pre-lock check clean: app errors, Vercel 5xx and games G1-G7 all quiet · runs 36a90be8
2026-11-30 · Watcher · Post-deploy check clean; no errors, no game issues · runs 9e72316f
2026-11-30 · Watcher · Deploy run: 5 scripts clean, no tickets; pre-lock in 89 min · runs dc4ac366
2026-11-30 · Watcher · pre-lock board run, all clean, no tickets · runs 9421ad4e
2026-11-30 · Watcher · Deploy f34eccd clean; app, Vercel 5xx and game checks all zero; board locks in 99 min · runs 57c4d59a
2026-11-30 · Watcher · Deploy dpl_7Pi READY, all scans clean, no tickets · runs 2ee8eaa9
2026-11-30 · Watcher · deploy 576fcfd clean; app, Vercel 5xx and G1-G7 quiet · runs 06405f39
2026-11-30 · Watcher · Deploy dpl_J2Xacs clean; app, Vercel 5xx, game and board checks quiet · runs cfb9f0df
CREW-LOG sportsvyn-data-keeper 2026-12-01 job=daily-season-backfill-2000-2001 status=ok rejected-skip deliverable=none
2026-12-01 · Watcher · Nightly: app and Vercel errors clean; BDL MLB feed still 401, already ticketed · runs 84dde40f
2026-12-01 · Watcher · Board open; scores clean, lobby probe blocked by expired probe token (SETUP ticket filed) · runs c470f0ac
2026-12-01 · Watcher · deploy run: 0 errors, 0 5xx, game rules G1-G7 clean; lobby probe blocked by expired token (open ticket) · runs e75da1ea
2026-12-01 · Watcher · deploy 2002da6: errors and games clean; lobby probe setup error, ticketed · runs 08673291
2026-12-01 · Watcher · Deploy 685f99d clean; lobby probe blocked by expired probe token, existing ticket updated · runs 970aad51
2026-12-01 · Watcher · Deploy d4c80f2 clean: errors, lobby, games all normal · runs 3c611164
2026-12-01 · Watcher · Deploy dpl_2NYR clean: app, Vercel, lobby and game checks all quiet · runs cf207150
2026-12-01 · Watcher · Deploy dpl_DiWktbNY clean; app, Vercel, lobby and game checks all quiet · runs 80c86dbc
2026-12-01 · Watcher · Pre-lock board run: all scans clean, no tickets · runs 34991e53
2026-12-01 · Watcher · deploy run clean: app/vercel errors 0, lobby 28 modules ok, G1-G7 clean · runs 3fbc03ed
2026-12-01 · Watcher · Deploy 3bc2501 checked: errors, lobby, games all clean · runs a9f9c43c
2026-12-01 · Watcher · Pre-lock board run clean: app errors, 5xx, lobby, G1-G7 all quiet · runs 730e459b
CREW-LOG data-keeper 2026-12-02 nothing: top job rejected, dry run identical, no deliverable
2026-12-02 · Watcher · nightly: 1 known BDL MLB 401 still open, no new findings · runs bf473c60
2026-12-02 · Watcher · Board-open run: app/vercel errors 0, lobby 28/28 ok, G1-G7 clean · runs b47c0721
2026-12-02 · Watcher · Pre-lock board run: all checks clean, no tickets · runs 0ef4b2db
2026-12-02 · Watcher · Deploy 431d969 clean; scores, lobby and site all quiet · runs 01f60bb7
2026-12-02 · Watcher · board-prelock (locks_in:119) clean: app 0 errors, vercel 0 5xx, lobby 28 modules, G1-G7 ok · runs a8486b43
2026-12-02 · Watcher · deploy run clean: no errors, lobby and games normal · runs f5978753
2026-12-02 · Watcher · Deploy 47c8373 checked: errors, lobby and game rules clean · runs 44e4dcef
CREW-LOG sportsvyn-data-keeper 2026-12-03 stuck: dry run exit 2, ticket filed, no deliverable
2026-12-03 · Watcher · nightly: app-errors 0, vercel 5xx 0, bdl MLB 401 still open (deduped), cost pace unknown · runs bfc3a55a
2026-12-03 · Watcher · Board open run: 4 scripts + game-watch clean, no tickets · runs 43bf2870
2026-12-03 · Watcher · Pre-lock board run: scripts clean, no tickets · runs ea41f6ea
2026-12-03 · Watcher · Pre-lock board run: all checks clean, no tickets · runs 6c4f54a7
2026-12-03 · Watcher · deploy c49afbc clean; all rules quiet · runs 7816e1c4
2026-12-03 · Watcher · Deploy dpl_7fEVL48 clean; lobby 28 modules ok; G1-G7 clean; no tickets · runs dcb23bd4
2026-12-03 · Watcher · deploy 6ee6897 clean; app, Vercel, lobby and game checks all quiet · runs 9d4685c8
2026-12-03 · Watcher · deploy run: all checks clean, no tickets · runs 426fb23a
2026-12-03 · Watcher · deploy faca184 clean; app, vercel, lobby (28 modules), G1-G7 all quiet · runs d84d6ff8
2026-12-03 · Watcher · deploy 990714a clean: app/vercel errors 0, lobby 28 modules ok, G1-G7 clean · runs 0073280a
2026-12-03 · Watcher · deploy e84a5a4 clean; app, vercel, lobby, games all quiet · runs 3242ad4a
2026-12-03 · Watcher · Pre-lock check clean: scores, lobby, site and deploy all normal · runs 1c508b6e
CREW-LOG sportsvyn-data-keeper nothing/stuck: dry run exit 2 setup error; ticket ac0a87d0 open, not re-filed
2026-12-04 · Watcher · nightly: site and games clean; BDL MLB 401 still open (ticket 32e3d098) · runs 7a323108
2026-12-04 · Watcher · Board open 09:00: app, Vercel, lobby (28 modules), game G1-G7 all clean; no new deploy · runs 0a3453d0
2026-12-04 · Watcher · deploy dpl_JBcZ clean; lobby, games, errors all quiet · runs 9958417e
2026-12-04 · Watcher · Deploy 42fef49 checked: errors, lobby and games all clean · runs 2b17c5d8
2026-12-04 · Watcher · Pre-lock board run clean; no errors, lobby and games normal · runs 383dbcce
2026-12-04 · Watcher · pre-lock board run clean; scripts and games all quiet · runs b67a3d62
2026-12-04 · Watcher · Deploy dpl_yLkn16bf clean; 0 errors, lobby 28/28, G1-G7 clean · runs d943eaea
CREW-LOG team-colours-recheck failed exit=1 CFBD timeout; ticket filed; no deliverable
2026-12-05 · Watcher · Nightly clean: 6 scripts ran, G1-G7 clean, provider and cost fine, no tickets · runs 72492df9
2026-12-05 · Watcher · board open, app, Vercel, lobby (28 modules) and game rules G1-G7 all clean · runs c14bb1a7
2026-12-05 · Watcher · Board pre-lock run clean: errors, lobby, deploy and games all quiet · runs 2ae787e9
2026-12-05 · Watcher · Board pre-lock run clean: no errors, deploy healthy, lobby and games all fine · runs 1eb848a1
team-colours-recheck failed exit=1 CFBD timeout
2026-12-06 · Watcher · Nightly clean: errors 0, providers fresh, cost pace unknown · runs bbcfeaa0
2026-12-06 · Watcher · Pre-lock board check clean; no problems found · runs 3d8399fb
2026-12-06 · Watcher · cfp-status window: allow-list missing on droplet, setup ticket filed, no CFP checks · runs a84680b7
2026-12-06 · Watcher · Board pre-lock run: app, Vercel, lobby, games G1-G7 all clean; no new deploy · runs 5ca14135
2026-12-06 · Watcher · deploy db839f3 clean, lobby and games normal · runs 5698b798
2026-12-06 · Watcher · Deploy 9FzP4VAx clean; app, Vercel, lobby and game checks all quiet · runs 183b0a9b
2026-12-06 · Watcher · board open 15:00 PT: all checks clean, no tickets · runs be97c3b2
2026-12-06 · Watcher · deploy run: 2 NBA G1 tickets (games still scheduled 11 min past kickoff); rest clean · runs a3b78170
2026-12-06 · Watcher · deploy clean; boards open, lobby and games normal · runs 9c5aa485
2026-12-06 · Watcher · CFP status check skipped: allow-list missing on droplet; SETUP ticket open · runs ab189196
2026-12-06 · Watcher · Deploy dpl_F293 checked: site, errors, lobby and games all clean · runs d4136bbc
2026-12-06 · Watcher · deploy run: app errors, 5xx, lobby clean; G1 hit on sac-den (filed soon) · runs 6a345b77
2026-12-06 · Watcher · Deploy 9a93bb3 checked: app, Vercel, lobby and game rules all clean; no tickets · runs 972e8904
CREW-LOG team-colours-recheck ok 0 would change; 9 primary-only rows left for review
2026-12-07 · Watcher · Nightly clean: app, Vercel, providers and cost all quiet; no tickets · runs 01e0cd53
2026-12-07 · Watcher · cfp-status window: allow-list missing on droplet, no check run · runs ea75990f
2026-12-07 · Watcher · deploy 04ab310 checked, no hits; lobby and games clean · runs c8e77a23
2026-12-07 · Watcher · deploy 85170a8 clean; 0 errors, lobby 28/28, G1-G7 clear · runs 0a27c6da
2026-12-07 · Watcher · Deploy dpl_5Vk checked: errors, lobby and games all clean · runs e599d17b
2026-12-07 · Watcher · deploy dpl_3AWf clean; app, edge, lobby and game rules all quiet · runs 8cd89199
2026-12-07 · Watcher · pre-lock board check clean, no tickets · runs 0ac2a2c3
2026-12-07 · Watcher · Pre-lock board run, all checks clean; no tickets · runs 7050c386
2026-12-07 · Watcher · Deploy dpl_Ek4n11U8 clean; app, Vercel, lobby and game checks all quiet · runs fde10a3b
2026-12-07 · Watcher · Board pre-lock (locks_in:59) clean: app, vercel, lobby, games G1-G7 · runs 7d89ecac
2026-12-07 · Watcher · CFP window check: no round open, nothing to check · runs cb8cbbd8
2026-12-07 · Watcher · deploy clean; lobby 29 modules ok; G1 blip cleared on recheck · runs 9b8487d7
2026-12-07 · Watcher · deploy dpl_Aesb5g3 clean; board open, lobby and games clean · runs 79bf94af
2026-12-07 · Watcher · deploy run clean: app, vercel, lobby, game checks all quiet · runs 7c1834b8
2026-12-07 · Watcher · deploy run clean: 6 scripts ok, G1-G7 clean, board open · runs 64068e58
2026-12-07 · Watcher · deploy dpl_AALDif5 clean; board open, lobby and games all quiet · runs 5364d192
2026-12-07 · Watcher · deploy clean (9c5cd67): app/vercel errors 0, lobby 29 ok, G1-G7 clean, board open · runs d586cea1
2026-12-07 · Watcher · Deploy a6a5adf and board checks clean; no errors, lobby fine, games fine · runs bdd2cd32
2026-12-07 · Watcher · deploy 7a7ae44 clean, board open, G1-G7 and lobby clean · runs 16424d9d
2026-12-08 · Watcher · Deploy 697514b checked: errors, lobby, games all clean; no tickets · runs c1395d24
2026-12-08 · Data Keeper · no log line · run fe7d666d
2026-12-08 · Watcher · Nightly clean: logs, providers, cost, deploy all quiet; no tickets · runs e5661fe0
2026-12-08 · Watcher · CFP window check: 12 clubs, no status excerpts, no proposals · runs ef0ab510
2026-12-08 · Watcher · pre-lock board run, all scripts clean, no tickets · runs 7aedb0e3
2026-12-08 · Watcher · Pre-lock board run; all checks clean, no tickets · runs e754367b
2026-12-08 · Watcher · CFP status window: 12 teams, 17 sources, no status changes proposed · runs 0b493730
2026-12-08 · Watcher · deploy dpl_5woi clean; app, vercel, lobby, G1-G7 all quiet · runs 58fefe44
2026-12-09 · Data Keeper · no log line · run ab88636d
2026-12-09 · Watcher · no log line · run 96e260c4
2026-12-09 · Watcher · cfp-status window: checked 20 of 169 missed-games players, no sources in excerpts, no proposals · runs 2f550137
2026-12-09 · Watcher · Deploy 300c173 checked; site, lobby and games all clean · runs 72ac6290
2026-12-09 · Watcher · Deploy 96effa0 and open board checked; all clean, no tickets · runs 1d7bc635
2026-12-09 · Watcher · board-open run clean: errors, lobby, deploy and games all normal · runs 0e99206f
2026-12-09 · Watcher · cfp-status window run: 12 teams, 0 excerpts, no status proposals · runs 9a859411
2026-12-10 · Data Keeper · no log line · run 1e3f144a
2026-12-10 · Watcher · Nightly clean: app, Vercel, providers, cost all normal; no tickets · runs 571f370a
2026-12-10 · Watcher · CFP window check: 12 clubs, no status news in sources, 0 proposals · runs 519343ea
2026-12-10 · Watcher · board prelock (locks_in:119): app-errors, vercel-errors, lobby-probe, game-watch all clean · runs 844c45a2
2026-12-10 · Watcher · pre-lock board run, 74 min to lock; app, vercel, lobby and G1-G7 clean · runs 062cd61e
2026-12-10 · Watcher · cfp-status window run: 12 clubs fetched, 0 status excerpts, 0 proposals · runs 0df59fb3
CREW-LOG: team-colours-recheck failed exit=1 CFBD timeout; ticket bbf73d07 updated; no deliverable
2026-12-11 · Watcher · nightly: app/vercel errors 0, providers ok, cost pace unknown, nothing filed · runs 6bfb8481
2026-12-11 · Watcher · CFP window check: 12 clubs, no status changes sourced · runs a54590d9
2026-12-11 · Watcher · Board pre-lock (119 min): app, Vercel, lobby, game checks all clean · runs 722fdf81
2026-12-11 · Watcher · cfp-status window: 12 teams read, no status proposals; checked 20 of 169 missed-game players · runs 565cb825
2026-12-12 · Data Keeper · no log line · run bf175b05
2026-12-12 · Watcher · Nightly: app, Vercel, providers, cost clean; retention overdue (info) · runs dfdc81a9
2026-12-12 · Watcher · cfp window: 12 clubs, 0 status excerpts, no proposals · runs b8a49a85
2026-12-12 · Watcher · board prelock (locks_in:119): app-errors, vercel-errors, lobby-probe, game-watch G1-G7 clean; no tickets · runs ccc3cca0
2026-12-12 · Watcher · Board open; app, Vercel, lobby and game checks all clean · runs 9029e393
2026-12-12 · Watcher · CFP window check: 12 clubs, no status excerpts, 0 proposals; 20 of 169 missed-game players checked · runs f5bd1f08
CREW-LOG team-colours-recheck ok would_change=0 no card; 9 cfb rows left UNFILLED by design (CFBD placeholder)
2026-12-13 · Watcher · nightly clean; C1 Vercel billing unreachable · runs bbef9275
2026-12-13 · Watcher · cfp-status window: 12 teams, 17 pages fetched, 0 status excerpts, 0 proposals; 20 of 169 missed-games candidates checked, no sources · runs 30393868
2026-12-13 · Watcher · Pre-lock board run: all rules clean, no tickets · runs 42ca9293
2026-12-13 · Watcher · Board run clean: 0 app/5xx errors, lobby 29/29 visible, no deploy change, G1-G7 quiet · runs af2f8960
2026-12-13 · Watcher · Pre-lock board check clean: no errors, lobby and games normal · runs 9b8ca66e
2026-12-13 · Watcher · CFP status window: 12 clubs checked, no status excerpts, no proposals · runs ccee1f79
2026-12-14 · Data Keeper · no log line · run 6f65231e
2026-12-14 · Watcher · Nightly: 6 scripts ran clean, no tickets; Vercel spend 3.40 MTD, budget unset · runs 47f554ed
2026-12-14 · Watcher · CFP window check: 17 pages, 0 status excerpts, no proposals · runs 062ba24b
2026-12-14 · Watcher · Board pre-lock (locks in 119m): app, Vercel, lobby, games G1-G7 all clean · runs 89bd6763
2026-12-14 · Watcher · Deploy dpl_b9bvVjft: 2 homepage 5xx on re-check, ticketed live; lobby and games clean · runs f2413a96
2026-12-14 · Watcher · deploy 5ff6a5b clean; app/vercel/lobby/G1-G7 no hits; board open · runs 229d7a47
2026-12-14 · Watcher · deploy dpl_EiSpy3DB clean; lobby and game rules quiet · runs af17dd5b
2026-12-14 · Watcher · Pre-lock board run clean; no errors, lobby and games normal · runs 7331a1d4
2026-12-14 · Watcher · deploy dpl_5qu4 clean; app/vercel/lobby/games all quiet · runs ab540da7
2026-12-14 · Watcher · Deploy dpl_A69p clean: app/vercel errors 0, lobby 29 modules ok, G1-G7 clear; locks in 44 min · runs 6095869b
2026-12-14 · Watcher · deploy clean; G1 stalled NBA WAS@BOS ticketed · runs 8b6b28e4
2026-12-14 · Watcher · cfp-status window: 17 sources fetched, no status statements, no proposals · runs 8b983712
2026-12-14 · Watcher · deploy 3fedb08 clean on app and lobby; two NBA draft games still unstarted 11 min past kickoff, filed 2 tickets · runs 06a0d0bb
2026-12-14 · Watcher · Deploy 544518a checked: no errors, lobby and games clean · runs 113d2943
2026-12-14 · Watcher · deploy clean; lobby and games quiet · runs dfca1415
2026-12-14 · Watcher · deploy 9c51806 clean; app, vercel, lobby (29 modules) and G1-G7 all quiet · runs b77e016b
2026-12-15 · Data Keeper · no log line · run 2e62e5db
2026-12-15 · Watcher · nightly clean; provider and app checks quiet; Vercel billing unreadable · runs edbf46cb
2026-12-15 · Watcher · cfp window check: 12 clubs, no status changes found, nothing to propose · runs 1d4475ed
2026-12-15 · Watcher · deploy c91e9d3 scanned, no errors, lobby and games clean · runs 5c477b34
2026-12-15 · Watcher · Deploy 533f3b3 checked: errors, lobby and games all clean · runs cf3fef27
2026-12-15 · Watcher · no log line · run 8fb5c819
2026-12-15 · Watcher · deploy dpl_BpNK2Nq3 clean; board open, lobby 29/29 visible, games G1-G7 clean, no errors · runs 0ef1815d
2026-12-15 · Watcher · deploy dpl_F7MSV5 clean; app, vercel, lobby, game rules all quiet · runs f8befd98
2026-12-15 · Watcher · Pre-lock board run: all checks clean, no tickets · runs 5d8a3239
2026-12-15 · Watcher · deploy dpl_4ydR clean: app, vercel, lobby (29 modules), G1-G7 all clear · runs 255c90a3
2026-12-15 · Watcher · Deploy dpl_4gmu clean: scans, lobby and games all normal; no tickets · runs cb0863d8
2026-12-15 · Watcher · Deploy facf0f7 clean; scores, lobby and site all normal · runs 2b80ecf5
2026-12-15 · Watcher · cfp window check: 0 status proposals; checked 20 of 169 · runs b856b744
2026-12-15 · Watcher · Pre-lock board check clean; no errors, lobby and game rules fine · runs 91616643
CREW-LOG: team-colours-recheck failed (CFBD timeout); no card, no deliverable; ticket bbf73d07 updated
$D · Watcher · Nightly clean; no hits, no tickets · runs ${RUN:0:8}
2026-12-16 · Watcher · deploy run clean: app, vercel, lobby, game rules quiet · runs a33c568f
2026-12-16 · Watcher · deploy 661998a clean; app, vercel, lobby, game rules all quiet · runs b9c7d307
2026-12-16 · Watcher · CFP status window: 20 of 169 missed-game players checked, no sources returned, no proposals · runs df671469
2026-12-16 · Watcher · Deploy e98b947 clean; board open, lobby and games fine · runs 9fc8a976
2026-12-16 · Watcher · Deploy f10a15e checked: site, lobby and games all clean · runs cb9aaf25
2026-12-16 · Watcher · Pre-lock check clean; no errors, lobby, deploy or game issues · runs 1b423add
2026-12-16 · Watcher · Pre-lock board run (lock in 119 min): app, vercel, lobby, game G1-G7 all clean · runs 5587b6d1
2026-12-16 · Watcher · CFP window scan: no status excerpts, no proposals · runs ace0a1ab
2026-12-17 · Data Keeper · no log line · run 7ec5978b
2026-12-17 · Watcher · Nightly scan clean; board open, lobby and game checks clean; no tickets · runs d1a455e1
2026-12-17 · Watcher · cfp window: 12 clubs, 0 status excerpts, no proposals · runs 66b845ca
2026-12-17 · Watcher · Board run clean: 29 modules, no game or 5xx hits, lock in 119 min · runs d8816767
2026-12-17 · Watcher · Pre-lock board run clean; no errors, lobby and games normal · runs ec0c0e40
2026-12-17 · Watcher · no log line · run 35471f88
team-colours-recheck failed exit=1 (CFBD timeout); ticket bbf73d07 updated; no deliverable
2026-12-18 · Watcher · nightly: app, Vercel, providers clean, no tickets; cost data unavailable · runs af193721
2026-12-18 · Watcher · cfp window check: 12 clubs, 0 status excerpts, no proposals · runs add41b75
2026-12-18 · Watcher · cfp prelock IU @ BYU: 20 checked, no status source, nothing proposed · runs ed5b58ae
2026-12-18 · Watcher · CFP prelock IU @ BYU: no status sources returned, no proposals · runs e74632fe
2026-12-18 · Watcher · Pre-lock check clean; scores, lobby and site normal · runs 1ed43aab
2026-12-18 · Watcher · CFP window check: 12 clubs, 0 status excerpts, no proposals · runs d4fe276f
2026-12-19 · Data Keeper · no log line · run 322170bf
2026-12-19 · Watcher · nightly clean: 5 scripts ok, no hits, no tickets · runs 33babe6c
2026-12-19 · Watcher · cfp-status prelock 44062 (IOWA @ TENN): no excerpts, no proposals · runs 91b20122
2026-12-19 · Watcher · cfp window: no source excerpts, no proposals; checked 20 of 167 · runs 546aadc6
2026-12-19 · Watcher · CFP prelock check for BOIS @ TEX: no status sources, no proposals · runs d5eda47c
2026-12-19 · Watcher · Pre-lock board check (locks in 119 min): scripts and game rules clean · runs 71405ef4
2026-12-19 · Watcher · CFP prelock check MIA-TTU: no status sources, no proposals · runs 5be59e13
2026-12-19 · Watcher · Pre-lock board run; all checks clean, no hits · runs 58e769b0
2026-12-19 · Watcher · CFP window check: 12 clubs, 17 sources, no status reports, no proposals · runs 5b9e25f9
2026-12-20 · Data Keeper · no log line · run 04075518
2026-12-20 · Watcher · nightly clean: app errors, Vercel 5xx, providers, cost all ok; no tickets · runs c3a8bfbe
2026-12-20 · Watcher · cfp window check: no round open, nothing to check · runs cac449e5
2026-12-20 · Watcher · Pre-lock board run clean: scores, lobby and site all normal · runs fa2af478
2026-12-20 · Watcher · Board open; scores, lobby and site all clean, nothing to ticket · runs dae242ee
2026-12-20 · Watcher · CFP status window check: no open round, nothing to check · runs 94c13f95
2026-12-21 · Data Keeper · no log line · run 3a5d4937
2026-12-21 · Watcher · Nightly clean: errors, deploys, providers and cost all quiet; no tickets · runs 344d9875
2026-12-21 · Watcher · CFP status window check: no status excerpts, no proposals; missed-games checked 20 of 118 · runs 1bef55a6
2026-12-21 · Watcher · Pre-lock board run, all scans clean, no tickets · runs cada3b25
2026-12-21 · Watcher · Pre-lock board run: 4 scripts clean, game rules G1-G7 clean, no tickets · runs 2aa98bb9
2026-12-21 · Watcher · CFP status check: no status news in the excerpts, no proposals · runs 65dbbdd1
2026-12-22 · Data Keeper · no log line · run 6dcff35c
2026-12-22 · Watcher · nightly: app/vercel errors clean, providers fresh, cost pace unknown, no tickets · runs d240050d
2026-12-22 · Watcher · cfp-status window: 0 excerpts, no proposals; 20 of 118 checked · runs 67a2bbd7
2026-12-22 · Watcher · Board pre-lock (119 min): no app, Vercel, lobby or game errors · runs ff9e3409
2026-12-22 · Watcher · cfp-status window: 8 teams, 0 excerpts, 20 of 118 missed checked, no proposals · runs bbfe3f3b
2026-12-22 · Watcher · Pre-lock board scan clean; no errors, lobby and games normal · runs 8527abc1
2026-12-23 · Data Keeper · no log line · run e47b20bf
2026-12-23 · Watcher · Nightly clean: app, Vercel and provider feeds quiet, no new tickets · runs 33362d5b
2026-12-23 · Watcher · CFP status window: 13 sources read, no status changes proposed; 20 of 118 missed-game players checked · runs 32b625d6
2026-12-23 · Watcher · Pre-lock board run clean: app, Vercel, lobby and game checks all quiet · runs 17ed0579
2026-12-23 · Watcher · Pre-lock board run: app, Vercel, lobby and G1-G7 clean; no tickets · runs d3953229
2026-12-23 · Watcher · CFP window check: 8 clubs, no status news, no proposals · runs e8d6f56a
2026-12-24 · Data Keeper · no log line · run 83e6f9d3
2026-12-24 · Watcher · nightly scan clean, no tickets; one odds-credit check skipped · runs 9b85a56e
2026-12-24 · Watcher · cfp-status window: 13 sources fetched, no status excerpts, no proposals; 20 of 118 missed-game players checked · runs 8e588de6
2026-12-24 · Watcher · board run clean; app, Vercel, lobby and game rules quiet · runs 4851a1db
2026-12-24 · Watcher · Pre-lock board run; all scans clean, no tickets · runs ede223e7
2026-12-24 · Watcher · CFP window check: 13 sources read, no status changes proposed · runs 3154f92b
2026-12-25 · Data Keeper · no log line · run c9c909d1
2026-12-25 · Watcher · nightly clean; 5 scripts ok, no tickets · runs 0e18297a
2026-12-25 · Watcher · Pre-lock board check clean; no errors, lobby and games normal · runs 72fe62e1
2026-12-25 · Watcher · CFP status window: 0 excerpts, no proposals; 20 of 118 missed-game players checked · runs 0a9ec07e
2026-12-25 · Watcher · board-open run: app/vercel errors 0, lobby 29 modules clean, G1-G7 clean, no ticket · runs d9d6def0
2026-12-25 · Watcher · CFP status window run: no status excerpts, no proposals · runs fb96ebef
2026-12-26 · Data Keeper · no log line · run 8293a3cb
2026-12-26 · Watcher · nightly: app-errors, vercel 5xx, retention, providers, cost all clean · runs 9dfe169e
2026-12-26 · Watcher · board pre-lock scan clean, no hits · runs 0f6cbda3
2026-12-26 · Watcher · cfp-status window: 0 excerpts, no proposals, checked 20 of 118 · runs 9bc73447
2026-12-26 · Watcher · deploy 30c49d7 clean; board open, no errors, lobby and games fine · runs 9344b8fb
2026-12-26 · Watcher · Deploy 36deb5c clean: errors, lobby and live games all normal · runs c955ea69
2026-12-26 · Watcher · Deploy scan: 1 new ticket, NBA IND-UTA still unstarted 11 min past kickoff · runs 6384b8b9
2026-12-26 · Watcher · board open 15:00 PT: scripts clean, game rules G1-G7 clean, no tickets · runs f60360b8
2026-12-26 · Watcher · Deploy 6a9cd0f checked: site, lobby and games all clean · runs 8d5e5644
2026-12-26 · Watcher · CFP status window: 8 clubs, 13 sources, 0 status statements, no proposals · runs ec0df55a
2026-12-26 · Watcher · Pre-lock check clean: errors, deploy, lobby and games all normal · runs 96b038e4
CREW-LOG nothing: team-colours-recheck dry run ok, 0 rows would change, no card
2026-12-27 · Watcher · Nightly scan clean: app errors 0, 5xx 0, providers ok, Vercel spend on pace · runs 349c6f11
2026-12-27 · Watcher · board prelock (locks in 119m): app, vercel, lobby, games G1-G7 all clean · runs cb160e1c
2026-12-27 · Watcher · CFP status window: no status excerpts, no proposals; 20 of 118 missed-game candidates checked · runs 52dca180
2026-12-27 · Watcher · Pre-lock check clean; no problems found · runs f38f14f8
2026-12-27 · Watcher · Deploy d142e10 scanned: app, Vercel, lobby and game rules clean · runs fb2dfd33
2026-12-27 · Watcher · board-open run: app-errors, vercel-errors, lobby-probe, game-watch G1-G7 clean · runs 798ce12a
2026-12-27 · Watcher · no log line · run 4d594da0
