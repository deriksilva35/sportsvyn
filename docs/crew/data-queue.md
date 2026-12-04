# Data Keeper queue

The Data Keeper (`crew/bin/data-keeper`, nightly 02:00 PT) takes the TOP UNCHECKED job below, runs
its `dry-run` command and nothing else, and hands Derik the result with the `apply` command. It
NEVER runs `apply`; Derik (or an Approve in CrewOS that replays this exact text) does. Check the box
by hand once a job is applied and verified, so the next night moves down the list.

Entry format (the script parses exactly this):

    - [ ] **<job title>**
      - script: the existing script in scripts/
      - dry-run: `node scripts/<script> <args>`   (no apply flag, ever; the script is refused if it has one)
      - apply: `<the exact command Derik runs by hand>`
      - parser: footballdb-import | team-colours-fill   (how crew/lib/dataKeeper.mjs reads that script's totals)
      - sample: a regex; the first 10 matching output lines are the sample rows
      - notes: free text
      - rejected: <YYYY-MM-DD> fp=<12 hex>   (only on a job Derik REJECTED; written by Derik's session)
      - blocked: <YYYY-MM-DD> failed <n> nights (exit <code>)   (only after a BLOCK: line; written by Derik's session)

A REJECTED JOB IS NOT PROPOSED AGAIN ON THE SAME DATA. The script still dry-runs it each night (seconds)
and fingerprints the totals lines (crew/lib/dataKeeper.mjs fingerprint()); the same fp = skipped, and
the night moves down the list. A different fp = the data changed: it is proposed again, marked as once
rejected. `rejected: <date>` without an fp skips the job without running it, until the line is removed.
The fp of a rejected card is the `fp=` on that night's SUMMARY line. The fp is the script's totals, so a
change to the job's script that changes its totals also counts as new data (proposed once more).

A FAILING JOB IS SKIPPED, NOT A SETUP ERROR (dk-skip-failed-job, Dec 4). A job whose dry run exits non-zero is
recorded (`failed:` line: job, exit, log path, first error lines), stays unchecked, and the night moves on to the
next job. Two failures in a row in one run stop it (exit 3). The same job failing 3 nights running prints `BLOCK:`;
Derik's session then writes the `blocked:` line above under the job, in a small PR, and the script skips it without
running until someone removes the line. Until the line lands the job is held (not run).

The dry run runs with `DATABASE_URL` = the read-only `CREW_READER_URL`, so a script that tried to
write would be refused by the database as well. Both scripts below only READ in a dry run
(`scripts/footballdb-import.mjs` passes `{ apply }` to its identity resolver; `team-colours-fill`
writes only inside `if (apply)`).

## Jobs

- [x] **daily-season-backfill 2000-2001**
  - script: scripts/footballdb-import.mjs
  - dry-run: `node scripts/footballdb-import.mjs 2000-2001`
  - apply: `DATABASE_URL="$PROD_DATABASE_URL" node scripts/footballdb-import.mjs 2000-2001 --apply`
  - parser: footballdb-import
  - sample: `^\d{4}\s+teams\(About\)|^\s+written=|^\s+\S.* -> never attached`
  - done: APPLIED on PROD Nov 30 2026 (2000: 569 rows, 2001: 548; nfl_player_season_totals created_at 17:39-22:29Z) but never ticked, so the Data Keeper re-filed it nightly and it was REJECTED in AVLIS on Dec 1 and Dec 2 (dk-rejected-job). Ticked Dec 2.
  - notes: step C of the Daily season-pool plan (mon-5). Reads the tracked workbooks in .data/footballdb/NFL_Player_Stats_1980-1999/ (they include 2000 and 2001). Contradiction = `gamesConflict` above 0. Quiet window only; the gate afterwards is 300 draws at 100% on PROD rows.

- [x] **daily-season-backfill 1997-1999**
  - script: scripts/footballdb-import.mjs
  - dry-run: `node scripts/footballdb-import.mjs 1997-1999`
  - apply: `DATABASE_URL="$PROD_DATABASE_URL" node scripts/footballdb-import.mjs 1997-1999 --apply`
  - parser: footballdb-import
  - sample: `^\d{4}\s+teams\(About\)|^\s+written=|^\s+\S.* -> never attached`
  - done: on PROD since Sep 4 2026 (1997: 530 rows, 1998: 520, 1999: 558 = 1608; nfl_player_season_totals created_at 00:44-00:46Z) but never ticked. Ticked Dec 2 on Derik's ruling (#133).
  - notes: "add 1997-2001" in the plan; follows 2000-2001. Same script and gate. Pre-2002 seasons fail mostly on the TE slot (footballdb has no position column), so read the positions step before the apply.

- [ ] **team-colours recheck**
  - script: scripts/team-colours-fill.mjs
  - dry-run: `node scripts/team-colours-fill.mjs`
  - apply: `DATABASE_URL="$PROD_DATABASE_URL" node scripts/team-colours-fill.mjs --apply`
  - parser: team-colours-fill
  - sample: `^\s+(FILL|UNFILLED)\s`
  - notes: fills only teams whose BOTH colour columns are NULL (CFB from one CFBD call, EPL from the reviewed table). The CFB half calls CFBD, so a FULL check needs cfbd.token in the crew host's secrets dir. Without it CFBD is not called, every colourless CFB team is listed UNFILLED "not checked - CFBD_API_KEY is not set", and the dry run exits 4 (SKIPPED: the keeper files no card and the job stays unticked) (dk-team-colours, Dec 4; before that it died with a stack trace and stopped the night). A real problem exits 1 with one `team-colours-fill: ERROR` line. Re-run when a new FCS opponent or promoted club appears.

Note: colour-source disagreement detection (comparing team colours across sources) is out of scope for month one.
