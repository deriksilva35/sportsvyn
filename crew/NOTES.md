v1.6 · Oct 22 2026 · REPO IS CANONICAL (crew/ in the sportsvyn repo; Drive archived) · watcher v1.5.1 · data-keeper v1.5 · fixer v1.5 · project.yaml v1.5.2 · budget option c · rung 2 · Watcher at v1.2 · Data Keeper v1.3 · stats script v1.0 (in repo)

## Schema pass (one pass once crew_tickets, briefs and tasks exist; then registration)

User, alias, paths
- Crew runs as Linux user `crew-sportsvyn`; OpenClaw (crewos-droplet) reaches it via SSH alias `sportsvyn-droplet` (never the IP). All files: replace `watcher@droplet` / `ssh droplet` with the alias.
- Paths move to /home/crew-sportsvyn/crew/{bin,worktrees,secrets,data}. The Oct 7 setup (wed-4) put the ~/crew/bin scripts, ~/crew/secrets, the two mini keys and the DEV sentinel creds under Derik's own user. The two keys and their private halves were removed Oct 8; the rest was listed then. Done: keys and scripts now live under crew-sportsvyn (~/crew/bin, ~/crew/secrets).
- Repo access: crew-sportsvyn gets its own clone of github.com/deriksilva35/sportsvyn on the droplet via a read-only GitHub deploy key scoped to this repo (Fixer worktrees come from that clone; the Fixer's PRs go out on the relay path: claude-relay, crewctl). It must not read Derik's ~/projects tree, which holds the other six repos.

DECISION: suite lock across users
- One lock for Derik's sessions (user derik) and the Fixer (user crew-sportsvyn); per project, never global.
- Mechanism: flock on /run/lock/sportsvyn-suite/suite.lock. Directory owned root:sportsvyn, mode 2770 (setgid, so the lock file stays group sportsvyn). Group `sportsvyn` contains derik and crew-sportsvyn. /run/lock is cleared at boot, so a systemd-tmpfiles entry recreates the directory: `d /run/lock/sportsvyn-suite 2770 root sportsvyn -`.
- scripts/suite.sh takes that path (umask 002), replacing ~/.sportsvyn-suite.lock; the "suite busy: <who> since <time>" message stays. Neither user's home holds the lock.
- CrewOS may shift Fixer suite runs if they overlap the Godot jobs (3b).

DECISION: tokens (isolation lives in the script)
- Vercel tokens are account-wide and cannot be scoped to one project. The isolation is in the script: vercel-errors and cost-watch in crew-sportsvyn's ~/crew/bin are hardcoded to the SPORTSVŶN Vercel project id and return only that project's data. The token sits in crew-sportsvyn's ~/crew/secrets (chmod 700); the Watcher never sees it, only script output.
- Cloudflare: none. sportsvyn.com DNS is on GoDaddy, so there is no cf-top or other edge script and no Cloudflare token; edge traffic is read from Vercel only.

Where things run (3c)
- Watcher: on OpenClaw (crewos-droplet), read-only role + forced-command scripts via sportsvyn-droplet. Soul b8cca024 / v1.5.4; v1.5.5 pending.
- Data Keeper: holds DEV write creds and its approved command writes PROD, so it runs on the droplet as a forced-command script under crew-sportsvyn; OpenClaw invokes it and reads the run back. The dashboard's Approve replay also executes there.
- Fixer: live on the relay path (claude-relay, crewctl, soul 263995f7), in droplet worktrees as crew-sportsvyn.

Rows
- Data Keeper queue: docs/crew/data-queue.md is replaced by `tasks` rows (agent_id = data-keeper, kind = data, payload = {job, script, scope}). Takes the oldest highest-priority `new` task, sets `taken`, sets `done` with result_ref = deliverable id. Only on its 02:00 PT run; a new task never starts a daytime run. Seed the current queue (season pool backfill 2000-2001 then 1997-1999; team colours re-check) by script.
- Fixer trigger: "ticket set to fix it" becomes crew_tickets status `approved`. Its outcomes map to statuses: PR opened = `pr-open`, product question = `needs-ruling`, can't reproduce = `cannot-reproduce`, cap hit or blocked = `stuck`. Its one question is the needs-ruling status, not a brief.
- Watcher and Data Keeper's one question becomes a `briefs` row with options (not a ticket, not a NEEDS DERIK line only).
- Watcher dedupe: open-tickets.md can be replaced by a query on crew_tickets (rule_id + key, status not closed); keep the memory file only if the schema has no key column.

After-decision lines (Outbox)
- Data Keeper already has them; align the wording to 00a: Send back = redo per Derik's note and file a new deliverable; Reject = drop the task (tasks status `dropped`) and record why in memory.

Also
- project.yaml: add `linux_user: crew-sportsvyn`, `ssh_alias: sportsvyn-droplet`, `lock_path: /run/lock/sportsvyn-suite/suite.lock`, and replace the `where_things_go` block with the 00a list (adds briefs and the needs-ruling route).
- Registration: this pass happens when SPORTSVŶN's turn comes, then registration.

## Stats script (for the shared Pulse agent) - v1.0

Source of truth: the repo, docs/crew/sportsvyn-stats (commit 76997a3), verified against the PROD schema Oct 13 2026. bin/sportsvyn-stats.README in this folder says how to install. Usage: `sportsvyn-stats [since-iso]`; default since = 24 h ago; malformed argument -> error=bad_since, exit 2. Output key=value only; no names, emails, ids or money. A failing query prints key=NA and counts toward errors=. Read-only transaction, 10 s statement timeout. House accounts (5) are excluded everywhere.

Install prerequisites (CrewOS): postgresql-client on the project droplet (psql is not installed today); crew_reader SELECT on users, sessions, daily_board_runs, daily_guest_runs, contests, contest_entries, nba_mock_drafts, nba_mock_setups, player_leagues, league_members (the verification run used the owner role).

Definitions (as verified)
- new_users: accounts created in the window.
- seen_users: accounts with any sign-in or game action in the window.
- active_users: distinct signed-in people with a game action (Daily run, contest entry created). Mocks are anonymous, so they are not in this number.
- sessions: auth sessions created or renewed in the window (30-day sessions; expires >= since + 30 days).
- guest_runs / guest_claims: signed-out Daily runs started / guest runs claimed into an account.
- played, by mode = a real game action in the window (contest entries counted by created_at, since lock/settle jobs touch updated_at):
  daily (runs started, signed-in + guest) · pickem · weekly (Weekly game) · draft (weekly Draft) · gamedraft (primetime Game Drafts) · other_contest (October, The Run, EPL) · mock_nfl / mock_nba (finished mocks, one table with a sport column) · leagues (created).
- how they played, one per mode: daily_finish_pct (runs with picks submitted / runs started) · daily_streak3_users (accounts on a 3+ edition Daily streak now, ET) · pickem_complete_pct (sheets picking every game on the board) · weekly_complete_pct and draft_complete_pct (all 6 slots filled; 6 is hardcoded, revisit if rosters change) · gamedraft_avg_pts · mock_a_grade_pct (mocks graded A+/A/A-) · mock_setups_saved · leagues_avg_members.
- contests.game_type values on PROD: pickem, weekly, draft, draft_game, october, run, epl_weekly_5.

Changed from v0.2 (tell Pulse): keys added seen_users, weekly_played, weekly_complete_pct, other_contest_played; mock_auto_pct replaced by mock_a_grade_pct (no auto-finish column exists).

First PROD run, since = 7 days ago (errors=0): new_users 8, seen_users 14, active_users 10, sessions 15, guest_runs 13, guest_claims 1, daily_played 24, daily_finish_pct 62.5, daily_streak3_users 1, pickem_played 2, pickem_complete_pct 50.0, weekly_played 1, weekly_complete_pct 100.0, draft_played 0, gamedraft_played 4, gamedraft_avg_pts 28.1, other_contest_played 1, mock_nfl_played 0, mock_nba_played 1, mock_a_grade_pct 0.0, mock_setups_saved 0, leagues_created 0.

## Fixer v1.3 decisions (Oct 20 2026)

Crew side built (CrewOS report): crew-sportsvyn has a fresh clone, the relay scripts and sportsvyn-suite (scripts/suite.sh under SV_SUITE_ENV=crew against the ci Neon branch, first run 6,551/6,552 in 13m16s). relay-sandbox runs tests in bubblewrap with only the ci env visible; model rounds have Read/Grep/Glob/Edit/Write only, no execution, no network.

DECISION: budget = option (c)
- 25 min wall clock per session, enforced by CrewOS. The relay runs a FAST SUBSET (the new test + test files of changed modules + repo guard tests), at most 2 runs per session.
- No full suite in a Fixer session. The PR's required CI check ("SPORTSVŶN test suite") is the full run; branch protection on main already requires it.
- Red CI: CrewOS may start ONE follow-up session on the same branch with the CI log; red again = stuck.
- Why: a local full run would duplicate CI's 13 min and hold the shared suite lock that Derik's sessions use. (a) and (b) both spend that time twice.
- Done: docs/crew/fast-subset.md lists the repo guard tests (hex census, zone guard, legal/census, age gate and any other repo-wide guards) so the subset catches what usually breaks.

DECISION: fix_allowed_paths (rung 2), v1.4 after CREW-1's glob check
- Allowed: app/**/*.{js,jsx,css}, components/**, lib/**, test/**, tests/**, **/*.test.mjs, docs/CREW-LOG.md.
- Never (wins over allow), fitted to the real tree: migrations/**, lib/migrations/**, **/*.sql; app/api/cron/**, vercel.json, lib/pollers/**, lib/cronCircuitBreaker.js, services/**; app/api/revenuecat/**, app/api/stripe/**, lib/stripe*, lib/appleIap.js, lib/membership.js, app/actions/membership.js, app/api/webhooks/**; coins (pending merge) lib/coins/**, app/coins/**, app/api/coins/**, lib/tremendous*; auth.js, proxy.js, app/api/auth/**, lib/auth/**, app/api/session/**, app/actions/emailOtp.js; lib/email/**, lib/emails/**, lib/resend.js, app/api/email/**, app/og/email/**, lib/push/**, app/api/push/**, app/api/**/send*/**; app/admin/**, lib/admin/**; .github/**, .env*, package.json and lockfiles, next.config.*; scripts/**, docs/crew/**, CLAUDE.md, docs/handoff.md, docs/decisions.md.
- Dropped as matching nothing: db/migrations/**, lib/cron/**, lib/revenuecat/**, auth.config.js, middleware.js, capacitor.config.*, ios/**, android/**, lib/drum/** (the iOS app lives in its own repo). The coins globs stay on purpose until coins-drum merges, then get re-checked.
- v1.4.1: lib/stripe* matches lib/stripeClient.js but not lib/stripe/x.js, so lib/stripe/** and lib/tremendous/** were added; every prefix glob is now paired with its folder form.
- Rule going forward: any new folder that sends, pays, authenticates, schedules or migrates joins the never-list before the Fixer works near it.

DECISION: rung 2 = PR only
- Output is a PR Derik merges by hand after green CI. No auto-merge, merge queue or self-approval until the two-key approver exists. SPORTSVŶN has real users.

Fixer statuses (v1.3 uses the schema names): approved -> pr-open | needs-ruling | cannot-reproduce | stuck. The fixed final message gains a CI line.
Archived: fixer SOUL v1.2, v1.3, v1.4 and NOTES v1.3, v1.4, v1.5 in _archive/.

## Repo canonical (Oct 22 2026, CrewOS adapter spec §3a)
- crew/agents/<agent>/SOUL.md, crew/project.yaml and crew/NOTES.md in the sportsvyn repo are the source of truth. CrewOS records agents.soul_ref = path + commit SHA of what is installed.
- Every SOUL or project.yaml change is a PR to crew/ in this repo (CI green, Derik merges). Never a Drive re-issue.
- Drive CrewOS/crews/sportsvyn/ is archived: all prior versions in _archive/, plus a one-line README pointing at the repo.
- Versions at the move: watcher v1.5.1, data-keeper v1.5, fixer v1.5 (alias sportsvyn-fixer, model claude-sonnet-5-5, never-list v1.4.1), project.yaml v1.5.2.

## Day 1 fixes (Oct 22 2026)
- Final-message template made literal (4 of 12 Watcher runs drifted from the fixed shape): Watcher v1.5.2.
- Watcher cadence moved from hourly-while-open to pre-lock (once per distinct lock time, max 2/day) plus open at 09:00 and 15:00 PT; that caps at 120/month instead of spending it by day 10.
- watch-rules.md moved into crew/ (crew/watch-rules.md); CrewOS installs it into the Watcher workspace at docs/crew/watch-rules.md.
- Fixer never-list gains crew/** (Fixer v1.5.1): it never edits SOULs, project.yaml, NOTES or the crew scripts.
- Data Keeper final message gains an APPLY line (Data Keeper v1.5.1).
- Versions: watcher v1.5.2, data-keeper v1.5.1, fixer v1.5.1, project.yaml v1.5.3.

## thu-1 (Oct 28 2026)
- Watcher v1.5.3: rule 1 exempts board-state from the SUMMARY-line rule by name (it prints one state line, open | locks_in:<m> | closed, for the poller), so its format is never a SETUP ticket. board-state itself unchanged; a test pins its output.
- dispatch refuses (exit 2, nothing run) any name not on its ALLOWED list of the eight crew scripts, as the host copy already did; the list now lives in the repo's dispatch.

## thu-4 (Oct 29 2026)
- game-watch: the Watcher's G1-G6 read path. Five new crew_stats views (g1_lock_unstarted, g2_card_incomplete, g3_kickoff_midnight_untbd, g4_board_unsettled, g5_retention_not_ok) hold each rule's SQL from watch-rules.md; G6 reads live_matches_v. `game-watch` (no arguments) prints `G<n> <severity> <key> <detail>` per firing row, then `SUMMARY game-watch g1..g6 status`. dispatch ALLOWED is now ten names and refuses any argument to game-watch. Watcher v1.5.4. PROD needs `scripts/crew-reader-grants.mjs --prod --apply` before the script can read there.

## fri-1 (Oct 30 2026)
- Watcher v1.5.5: log_line is the CrewOS standard `<YYYY-MM-DD> · Watcher · <one line> · runs <run id first 8 chars>` (replaces "CREW-LOG line"); the trigger is reported as CrewOS gave it (cron | deploy | board | manual), never inferred, `manual` if none.

## fri-5 (Oct 30 2026)
- Watcher v1.5.6: trigger via crew-trigger; examples made generic.

## fri-8 (Oct 30 2026)
- Watcher v1.5.7: summary.log_line is only the single CrewOS log line (the Boss copies it verbatim into docs/CREW-LOG.md); all scan detail goes in summary.scan.

## sun-1 (Nov 2 2026)
- Watcher v1.5.8: rule 3 says G1-G7. game-watch gains G7 (past start, not live: a match still `scheduled` 15+ min after kickoff, severity live, key match id) via the view crew_stats.g7_past_start_not_live; SUMMARY line gains g7. PROD needs `scripts/crew-reader-grants.mjs --prod --apply` first. provider-health now counts a 401/403/429 on any BDL endpoint the product uses as stale and names it.

## Nov 3 2026 (lobby-probe)
- lobby-probe: the Watcher's check that the signed-in lobby renders (rule P9, watch-rules.md). After the 3 Nov outage (one module threw and the lobby went blank for every signed-in entrant while all other checks stayed green) the lobby now fails module by module (PR #95) and renders one hidden health marker plus a stable `data-sv-lobby-error` attribute; `lobby-probe` (no arguments) loads `/` as a dedicated probe account (`users.is_probe`, migration 150, never a person, excluded from every count, leaderboard and email) and exits 1 on the error state or any hidden module. dispatch ALLOWED is now eleven names and refuses any argument to lobby-probe. New secret `probe.token` (a long-lived session token, minted by `scripts/crew-probe-account.mjs --mint-token` into the file by pipe, never printed). Watcher SOUL not changed: it needs a P9 line and the dedupe keys from watch-rules.md at the next SOUL version.

## Nov 11 2026 (plainly-line, CrewOS ruling 00d)
- Watcher v1.5.9, Data Keeper v1.5.2: the final message gains a last line, PLAINLY: <one sentence> (first person, everyday words, 120 characters or fewer; CrewOS stores it), with three examples each. Nothing else about either agent changes. The Fixer is unchanged: CrewOS's relay runner writes its final message.
- Watcher v1.5.9 and Data Keeper v1.5.2: installed + registered by CrewOS from 5bce9697, Nov 11 2026, 4:20 PM PT. project.yaml soul_refs record both. New test scripts/footballdbImportDryRun.test.mjs pins that the Data Keeper's footballdb job script writes nothing without --apply.

## Dec 1 2026 (cfp-status-watch)
- Watcher v1.5.10: adds the cfp-status check, active Dec 6 2026 - Jan 25 2027 only (nightly run). It finds availability changes (OUT | Q | OPTED_OUT | ACTIVE) for clubs alive in The Run - CFP from public news and official team or conference reports (ESPN excluded; no site whose terms forbid scraping) and files ONE ask-first deliverable per player with an apply_command. v1.5.10 carries cfp-status only. Alive clubs are read from contests/teams/players as crew_reader (existing base-table grants): no new view, no migration.
- apply_command: `node scripts/player-status-apply.mjs --target prod --sport cfb --player <players.id> --status <OUT|Q|OPTED_OUT|ACTIVE> --reason "..." --source <url>`. It calls lib/run/statusApply.js applyPlayerStatus, the same function /admin/player-status uses (row source admin, updated_by watcher; migration 156 allows only provider|admin), and fires the swap push for OUT/OPTED_OUT. Run only after Derik approves; never automatic.
- project.yaml soul_refs.watcher is CrewOS to update when it installs v1.5.10.

## Dec 1 2026 (Watcher v1.5.11: tue-guard + cfp-status script + cfp-locks; relay watcher-1.5.11 v3)
- tue-guard: the Watcher runs lobby-probe (P9) on every board and deploy run (error_page = live, hidden:<module> = soon), and a NEW app_errors signature on a `lobby:*` or `page:*` service is live on first occurrence. Swallowed errors (`.catch(() => null / [] / {})`, empty catch) fail CI through lib/lint/swallowedCatch.test.mjs against a 448-site baseline that only goes down (warn in eslint.config.mjs).
- cfp-locks (no arguments): JSON lock times of the open + next CFP Run round, the game's own lock rule (crew/lib/cfpRound.mjs, pinned to lib/run/rules.js).
- cfp-status (no arguments, spec approved by CrewOS ops): only the urls in ~/crew/cfp-status.allowlist.json (ops fills it from crew/cfp-status.allowlist.example.json after Dec 6), robots.txt honoured, no cookies, no link-following, redirects stay on listed hosts, espn.com refused; caps 1 MB / 10 s per page, 25 fetches / 90 s per run; log ~/crew/logs/cfp-status.log. The Watcher's only availability reader.
- SOUL: a cfp-status run is known ONLY from the crew-trigger line (`trigger=cfp-status reason=window|prelock`, one block in the SOUL, ops adjusts the strings there); CrewOS poll-triggers send them at 09:00 + 17:00 PT and 3 h before each CFP round's locks_at; $0.10 each, cfp check only; the 06:00 nightly is unchanged and never does it.
- locks_at: lib/run/relock.js keeps an unsettled, not-yet-locked Run round's locks_at at its first kickoff (creation's rule, live rows) after every CFB games sync (gridiron-games 5 min within 36 h; gridiron-season daily 09:00Z for the rest). It is the round's FIRST lock only; cfp-locks lists every club's lock. Deliverables: kind cfp-status via exit.publish, APPLY line `cd ~/projects/sportsvyn && node scripts/player-status-apply.mjs ...`.
- CrewOS: add lobby-probe, cfp-locks, cfp-status to the Watcher's reach.ssh scripts, the Watcher's exit.publish row (as the Data Keeper's), the cfp-status schedules, and install the allow-list file.
- lobby-probe token expiry (1 Dec 2026, CrewOS probe-expiry spec, after the probe token lapsed and the Spotter filed NEEDS DERIK): a non-secret sidecar `probe.token.expires` (written by `scripts/crew-probe-account.mjs --print-expiry`, read-only on PROD) is read before any request; `token_expires= days_left=` on every SUMMARY; <=30 days = status=warn reason=token_expiring with fingerprint=probe-token-expiring (exit 0); missing = status=warn reason=token_expiry_unknown; 0/past = status=error reason=token_expired (exit 2, no request). Watcher v1.5.12 files ONE soon NEEDS DERIK ticket keyed by the fingerprint. dispatch ALLOWED unchanged. soul_refs.watcher bumps after CrewOS installs v1.5.12.
- cfp-status missed games (2 Dec 2026, player-card-fix; capped per the CrewOS ops review of #129): candidates are QB/RB/WR/TE on clubs in scope who have played this season and missed their team's last game or 2+ of its last 5 (the player card's rule, crew/lib/footballAvailability.mjs - moved INTO crew/ so cfp-status imports nothing outside it; the app re-exports it from lib/run/footballAvailability.js). Ranked by season PPR avg (per game played), then current miss streak, then most recent miss; at most 20 checked per run. `missed:` = window scope (the round's clubs), `missed_by_match:` = prelock scope (one match's two clubs); cfp-status takes no arguments, so both print and the Watcher (v1.5.12) picks by its trigger line and reports "checked K of N; skipped N-K" with the next 5 skipped named. PROD round 262 check: 279 candidates (499 never-played roster names excluded), 20 checked, 259 skipped, Toney ranked 1st at 32.5 PPR avg; Malachi Toney (MIA) 8 of 12, last played Oct 31.
- crew/ is self-contained (ops review of #129): crew/lib/crewStandalone.test.mjs fails on any runtime import that leaves crew/ and runs crew/bin/cfp-status from a temp ~/crew holding only bin + lib (stubbed database). Test files that pin a crew copy to the app are named in its TEST_PARITY list.
- Watcher v1.5.12 installed by CrewOS from 3f0bddb2 (#129 merge), Dec 1 2026 23:05Z, card 0127; soul_ref recorded. project.yaml soul_refs.watcher = 3f0bddb2 (was 5bce9697, v1.5.9).
- Data Keeper v1.5.3 (dk-rejected-job, 2 Dec 2026): the 2000-2001 backfill (top unchecked job in docs/crew/data-queue.md) was dry-run and re-filed every night from Nov 8, including after Derik REJECTED it in AVLIS on Dec 1 and Dec 2: crew/lib/dataKeeper.mjs always took the top unchecked job, and the Data Keeper (no arguments, no queue edits) could not skip it. Now a queue entry carries `rejected: <date> fp=<12 hex>`; the script still dry-runs it, fingerprints the totals lines, skips it while the fp is unchanged and works the next job; SUMMARY gains `fp= skipped=`. THE STUCK JOB WAS ALREADY DONE: PROD has 2000 = 569 and 2001 = 548 rows in nfl_player_season_totals, created Nov 30 17:39-22:29Z, but its box was never ticked; it is ticked now. The crew host's checkout (~/crew/worktrees/sportsvyn-main) is at 263995f7 (Oct 22), so its dry runs used a six-week-old footballdb-import (pre fri-11/fri-12). SOUL rule 3a: a rejected job+fp in cursors.md is never re-filed. 1997-1999 was the same case (on PROD since Sep 4: 530 + 520 + 558 = 1608 rows, never ticked); ticked on Derik's ruling, so the next unchecked job is the team-colours recheck.
- Data Keeper v1.5.3 installed by CrewOS from 24a622f6 (#133 merge), Dec 2 2026 17:40: SOUL sha256 b9ddaaf4... at /home/crew/crew/agents/sportsvyn-data-keeper/SOUL.md (CrewOS's registry is the source of that path); crew worktree ~/crew/worktrees/sportsvyn-main moved to 24a622f6. project.yaml soul_refs.data_keeper = 24a622f6 (was 5bce9697, v1.5.2). `npm ci` on the crew host failed EUSAGE (lockfile missing optional platform entries under npm 11.19.0): the lockfile fix is its own PR.
- Data Keeper v1.5.4 (dk-skip-failed-job, 4 Dec 2026, Derik's ruling "skip and carry on"): run e444c33d stopped the night with exit 2 because the team-colours dry run exited 1 (`CFBD_API_KEY missing in env`: the crew host has no cfbd.token; the script itself is fixed in its own PR). Now a job whose dry run exits non-zero is a `failed:` line (exit, log path, up to 3 `  error:` lines), left unticked, and the night moves on; setup failures (reader URL, repo, queue entry, script missing from the checkout, unparsable totals) still exit 2; two job failures in a row exit 3 (status=stopped); the same job failing 3 nights running prints `BLOCK:`, is held until Derik's session writes `blocked: <date> ...` under it in data-queue.md, then skipped without running until the line is removed. SUMMARY gains `failed= blocked=`; status adds failed|stopped.
- Data Keeper v1.5.5 (dk-keeper-pin, 4 Dec 2026, Derik's rulings): the crew worktree sportsvyn-main moved from 47c83730 to e84a5a46 on Dec 4 16:50:35Z with no install - CrewOS's `sportsvyn-suite` runs `git reset --hard origin/main` there (suite.owner 16:50:34Z; routine since Oct 20). The keeper now runs job scripts ONLY from a separate detached checkout, ~/crew/worktrees/sportsvyn-keeper, at the sha in ~/crew/keeper.pin (both installed by a CrewOS install card and watched by crew-provision's drift line); HEAD != pin or no readable pin = exit 2 (setup failure, not warn-and-run). The queue is still read from sportsvyn-main (tracks main), so rejected:/blocked: lines apply without an install; a job whose script is not at the pin is `skipped: (not in pinned sha: ...)`, neither failed nor counted. SOUL rule 3f.
- Review of #146/#147 (Dec 4): "not checked" is SKIPPED - a dry run exiting 4 (team-colours-fill with no CFBD key) or reporting anything "not checked" is a `skipped:` line, no card, never ticked, counted toward neither the 2-in-a-row stop nor the 3-night BLOCK (a skipped night ends a failure streak; between failures in one run it is neutral). cfbd.token hand step (read -rs, write-new + chmod 600 + mv) in crew/README.md.
