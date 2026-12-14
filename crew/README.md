# crew/ (SPORTSVŶN)

This folder is the source of truth for the SPORTSVŶN agent crew (CrewOS, adapter spec §3a).

- crew/agents/watcher/SOUL.md, crew/agents/data-keeper/SOUL.md, crew/agents/fixer/SOUL.md
- crew/project.yaml, crew/NOTES.md
- crew/bin/ and crew/lib/: the droplet scripts (installed under crew-sportsvyn ~/crew/bin as forced commands; contract and SUMMARY formats below)
  SELF-CONTAINED: ~/crew/{bin,lib} is all the crew host has, so no crew/ runtime file imports anything outside crew/ (node: builtins and crew files only). crew/lib/crewStandalone.test.mjs guards every import and runs crew/bin/cfp-status from a temp ~/crew holding only bin + lib. Shared rules live IN crew/lib and the app imports them from there (crew/lib/footballAvailability.mjs <- lib/run/footballAvailability.js).

CrewOS installs from this repo and records agents.soul_ref = path + commit SHA.
Every change to a SOUL, project.yaml or NOTES.md is a PR into this folder (required check green, Derik merges). Never edit a Drive copy.
Drive CrewOS/crews/sportsvyn/ is archived for this project (old versions in _archive/).

## The scripts

`crew/bin` is the reviewed source of the scripts CrewOS runs as SSH forced commands under user
`crew-sportsvyn` (`~/crew/bin`, with `crew/lib` beside it). They are plain node (>= 20.11, no
dependencies) and read-only. `dispatch` is the forced-command router: it runs ONE script from
`~/crew/bin` by name, only if the name is on its ALLOWED list (the eleven scripts in the table below; anything
else exits 2 and runs nothing), and passes only whole-number arguments (sportsvyn-stats: one
optional `YYYY-MM-DDTHH:MM:SSZ`).

Install / update (on the droplet, as crew-sportsvyn):

    mkdir -p ~/crew/bin ~/crew/lib && cp crew/bin/* ~/crew/bin/ && cp $(ls crew/lib/*.mjs | grep -v '\.test\.mjs$') ~/crew/lib/ && chmod 755 ~/crew/bin/*

## The contract (every script)

- No argument except the ones listed below; anything else is exit 2.
- Never prints a secret (token, URL with a password): every output line and error is scrubbed.
- Exit 0 ok / 1 regression found / 2 setup error (missing secret, unreachable DB or API, bad argument).
  `data-keeper` alone also has exit 3: two job dry runs failed in a row in one run (`status=stopped`).
- The LAST stdout line is exactly one `SUMMARY <script> key=value ...` (space-separated, no spaces in
  values, `-` for empty or unknown). On exit 2 it is exactly
  `SUMMARY <script> status=error reason=<kind>:<host>` with kind one of `unreachable | auth | not_found | timeout`
  (a human `<script>: error: ...` line, redacted, may precede it). `<host>` names what failed: an API or DB
  hostname (port dropped to `_`), a secret file name, or a local label. Never a secret, a query string or a
  connection string. `board-state` is the exception: it prints one state line and, on exit 2, nothing at all.

  | kind | when | host |
  |---|---|---|
  | `timeout` | an HTTP/DB call's AbortSignal fired, before headers OR while the body was read; or the 9.5 s script deadline (`timeout:deadline`) | the API/DB host |
  | `unreachable` | DNS, TLS, connection refused; any HTTP status other than 401/403/404 (5xx, 429, ...); non-JSON or empty DB reply; an unexpected internal error (`unreachable:internal`) | the API/DB host |
  | `auth` | HTTP 401/403; a missing or malformed secret | the API host the token would have called (`api.vercel.com`), or `crew-reader.env` for the DB URL |
  | `not_found` | HTTP 404; bad or extra arguments (`not_found:args`); unknown script (`not_found:script`); repo checkout missing (`not_found:repo`); data-keeper's pinned checkout off its pin or its pin missing (`not_found:keeper-pin`) or absent (`not_found:keeper-checkout`); data-keeper queue/job refused or unparsable (`not_found:data-queue`, `not_found:dry-run-totals`) | the API host, or a local label |
- At most 10 s (a 9.5 s deadline is enforced, every HTTP/DB call has a timeout); `data-keeper` is the
  one exception.
- Read-only. The DB is reached as `crew_reader` (SELECT on the `crew_stats` views; each call is a
  read-only batch that starts with `SET LOCAL default_transaction_read_only = on`).

## Secrets and config (CrewOS provides)

`~/crew/secrets` (chmod 700; override with `CREW_SECRETS_DIR`, which tests use):

| File | Holds | Used by |
|------|-------|---------|
| `crew-reader.env` | `CREW_READER_URL=postgres://crew_reader:...` (the PROD reader) | app-errors, retention-status, provider-health, board-state, data-keeper, game-watch |
| `vercel.token` | a Vercel token (account-wide; the scripts are pinned to project `sportsvyn`, `prj_dnWLrT1wn34YScbMwQgtGT3WYVoE`, team `deriksilva35s-projects`) | vercel-errors, latest-deploy, cost-watch |
| `resend.token` (optional) | a Resend API key | cost-watch (`resend_sent_mtd`; `-` without it) |
| `bdl.token` (optional) | the BDL key | provider-health, for the live endpoint probe (without it the probe is skipped, `probe=skipped`) |
| `cfbd.token` (optional) | the CFBD key; one line, chmod 600, owner crew-sportsvyn; installed by hand (below), never in argv or printed | data-keeper: loaded into `CFBD_API_KEY` for the job dry runs only (read-only use: the team-colours CFB half makes one CFBD GET); without it that job exits 4 = skipped |
| `probe.token` | a long-lived Auth.js session token of the crew probe account (`users.is_probe`); created by `scripts/crew-probe-account.mjs --mint-token` piped into this file (chmod 600), revoked with `--revoke`; never printed | lobby-probe |

Other environment: `CREW_REPO` (the checkout data-keeper reads `docs/crew/data-queue.md` from; default
the checkout the scripts sit in, else `~/crew/worktrees/sportsvyn-main`, which tracks main), `CREW_KEEPER_REPO`
(the pinned checkout data-keeper runs job scripts from; default `~/crew/worktrees/sportsvyn-keeper`),
`CREW_KEEPER_PIN` (default `~/crew/keeper.pin`), `CREW_DATA_DIR` (data-keeper output, default `~/crew/data`),
`CREW_JOB_TIMEOUT_MS`.

**data-keeper's two checkouts (dk-keeper-pin, 4 Dec 2026).** The queue is read from
`~/crew/worktrees/sportsvyn-main`, which tracks main (CrewOS's `sportsvyn-suite` resets it to origin/main), so a
merged `rejected:` / `blocked:` line applies without an install. Job scripts run ONLY from
`~/crew/worktrees/sportsvyn-keeper`, a detached worktree that only a CrewOS install card moves, and only when its
HEAD equals the sha in `~/crew/keeper.pin` (one line, the 40-hex sha + newline, 0644, owner crew-sportsvyn).
Pin missing, unreadable or not a sha -> exit 2 `reason=not_found:keeper-pin`; HEAD != pin -> exit 2
`reason=not_found:keeper-pin`; no checkout -> exit 2 `reason=not_found:keeper-checkout`. Nothing runs in any of
those. A queued job whose script is not in the pinned checkout is `skipped: <job> (not in pinned sha: scripts/x.mjs)`
(not a failure, not counted toward the stop or the BLOCK) until an install moves the pin.

## Scripts

| Script | Args | SUMMARY | Exit 1 when |
|--------|------|---------|-------------|
| `app-errors` | `[window_min=60]` | `SUMMARY app-errors status=ok\|regression window_min=60 errors=N new_hashes=N top_source=<service\|->` | `new_hashes > 0` (a stack_hash first seen inside the window) |
| `vercel-errors` | `[window_min=60]` | `SUMMARY vercel-errors status=ok\|regression window_min=60 errors_5xx=N routes=N top_route=<path\|->` | `errors_5xx > 0` |
| `retention-status` | none | `SUMMARY retention-status status=ok\|regression tables=N overdue=N largest=<table>:<rows>` never for overdue (informational: overdue counts print with `status=ok` until a pruner exists; tables: app_errors, push_sends, daily_guest_runs, sessions; 30-day rule in watch-rules.md "retention") |
| `provider-health` | none | `SUMMARY provider-health status=ok\|regression providers=N stale=N stalest=<provider>:<minutes\|never>` (or `<provider>:<endpoint>:<status>` for an auth/throttle error) ` probe=ok\|bad\|skipped ratelimit_low=<sports\|->` | `stale > 0` (BDL, CFBD, odds, FFC; a 401, 403 or 429 in `provider_errors_v` within 15 min also counts as stale for that provider and outranks age, e.g. `stalest=cfbd:scoreboard:401`; 5xx stays informational unless stale by age; with `bdl.token` present one per_page=1 GET per BDL endpoint the product uses (NBA games, box_scores/live, plays, stats; NFL, NCAAF, MLB; list in crew/lib/bdlProbe.mjs) makes a 401/403/429 on any of them stale and names it, and a sport under 10% of `x-ratelimit-limit` is printed `ratelimit LOW` (informational); the retired injuries feed (the wire cron, off since 29 Sep) is not listed; cadences in watch-rules.md "provider-health") |
| `cost-watch` | none | `SUMMARY cost-watch status=ok\|regression vercel_usd_mtd=X neon_usd_mtd=X resend_sent_mtd=N pace=ok\|over\|unknown` | `pace=over`, only when the Vercel monthly figure (BUDGET line in watch-rules.md) is a known number and month-to-date projects past it; while it is `unknown`, `pace=unknown`; unknown values print `-` and never count as over |
| `latest-deploy` | none | `SUMMARY latest-deploy status=ok\|regression deploy_id=<dpl_x> state=READY\|ERROR\|BUILDING commit=<sha7> created=<ISO8601>` | `state=ERROR` (production target) |
| `board-state` | none | prints one line: `locks_in:<m>`, `open` or `closed` | never; exit 2 prints nothing |
| `data-keeper` | none | `failed:` / `  error:` / `BLOCK:` / `skipped:` lines, then `SUMMARY data-keeper status=ok\|regression\|failed\|stopped job=<id> rows_before=N rows_after=N would_change=N dry_run=<path> fp=<12 hex> skipped=N failed=N blocked=N` (job=- when no job is proposed; status=failed = no card and at least one job failed, exit 0; status=stopped = two job failures in a row, exit 3) | the dry run's data contradicts itself |
| `game-watch` | none (any argument is exit 2; dispatch refuses one too) | one line per firing row `G<n> <page\|warn\|live> <key> <detail>`, then `SUMMARY game-watch g1=N g2=N g3=N g4=N g5=N g6=N g7=N status=ok\|regression` | any rule fired: G1 unstarted game past lock, G2 card with no pickable game, G3 midnight-ET kickoff without TBD, G4 board unsettled 6 h after its last final, G5 retention job not ok, G6 frozen live game, G7 scheduled game 15+ min past kickoff (rules, severities and dedupe keys: watch-rules.md "game-watch") |
| `lobby-probe` | none (any argument is exit 2; dispatch refuses one too) | zero or more `lobby: module hidden by error: <name>` lines, then `SUMMARY lobby-probe status=ok\|regression modules=N hidden=N reason=<-\|error_page\|hidden:<a,b>\|no_marker\|http_<5xx>>` then ` token_expires=<YYYY-MM-DD\|-> days_left=<n\|->`; status=warn for an expiring/unknown token (see below) (exit 2: `auth:probe.token` for a missing, expired or revoked token or a signed-out page, `timeout:` / `unreachable:<host>`) | GET `/` as the probe account shows the whole-lobby error state, any module hidden by an error, no health marker, or a 5xx (rule P9 in watch-rules.md; `CREW_PROBE_URL` overrides the URL for tests) |
| `cfp-locks` | none (any argument is exit 2; dispatch refuses one too) | ONE line of JSON `[{match_id, teams, lock_at_utc}]` for the open and next CFP Run round (not the preview; `lock_at_utc` null = kickoff TBD or postponed), then `SUMMARY cfp-locks status=ok rounds=N matches=N next_lock=<iso\|->` | never exits 1: it is a schedule reader (CrewOS starts the one-shot cfp-status runs 3 h before each lock); the lock rule is the game's (crew/lib/cfpRound.mjs, pinned to lib/run/rules.js) |
| `cfp-status` | none (any argument is exit 2; dispatch refuses one too) | ONE line of JSON `[{team, url, fetched_at, excerpt}]` (plain text), then `missed: {candidates, checked: [<=20 {team, team_id, player, player_id, position, played, of, streak, missed_of_last5, last_played, last_missed, ppr_avg}], skipped, next_skipped: [5 names]}` (window scope: the round's clubs), then `missed_by_match: {<match_id>: {teams, candidates, checked, skipped, next_skipped}}` (prelock scope: that match's two clubs); candidates played this season and missed the team's last game or 2+ of its last 5 (the player card's rule, crew/lib/footballAvailability.mjs), ranked by season PPR avg, then current streak, then most recent miss, cap 20; then `SUMMARY cfp-status status=ok teams=N urls=N fetched=N refused=N failed=N capped=N excerpts=N missed=N missed_checked=N hosts_checked=N/M pages_fetched=N` (hosts_checked: hosts whose robots.txt answer the run reached, cache or fetch, of the hosts in scope - fewer = a capped, partial run; pages_fetched: page requests, robots.txt excluded) (exit 2: `not_found:cfp-status.allowlist.json` when ~/crew has no allow-list) | never exits 1: the Watcher reads the excerpts and files ask-first deliverables (SOUL v1.5.11); a site that fails or refuses is logged, not exit 2 |
| `sportsvyn-stats` | `[since]`, `YYYY-MM-DDTHH:MM:SSZ` (default 24 h ago) | none: key=value lines only (Pulse usage numbers, no PII or money); source `docs/crew/sportsvyn-stats`, installed separately | never; a malformed `since` prints `error=bad_since`, exit 2 |

Notes:

- **app-errors**: `errors` counts distinct error signatures (service + stack_hash) seen again in the
  window, not occurrences (the table keeps one row per signature); message text is never read.
- **vercel-errors**: reads the same request-log endpoint the Vercel CLI uses, filtered to production 5xx.
- **cost-watch**: `neon_usd_mtd` is always `-`: Neon bills compute hours, not dollars (its API reports hours and bytes). `vercel_usd_month` (Derik's plan line item, `<VERCEL_MONTHLY_USD>`) is `unknown` until he sets it; until then `vercel_usd_mtd` prints and `pace=unknown`, never `over`. Billing charges are a 13 MB+ JSON-lines export that grows through the month (about 5.5 s to first byte); it is streamed line by line with an 8 s budget, and if it cannot be read in time (timeout, 403/404, unreachable) the field prints `-`, `pace=unknown`, the script stays `status=ok` exit 0, and a detail line says `vercel billing unavailable: <kind>:api.vercel.com`. A failed Resend call likewise leaves `resend_sent_mtd` `-`. Only a missing `vercel.token` is exit 2 (`auth:api.vercel.com`).
- **board-state**: a PUBLIC board is a `contests` row that is opened (`opens_at <= now`), not settled
  and not locked (`locks_at` null or in the future). Leagues' private drafts, Survivor, the Daily and
  per-user entries are other tables and are not read. `locks_in:<m>` when the soonest lock is within 120 min.
- **data-keeper** (a failing job is skipped, not a setup error: see crew/lib/dataKeeper.mjs's header, dk-skip-failed-job): takes the top UNCHECKED job in `docs/crew/data-queue.md` that is not REJECTED on unchanged data (a `rejected: <date> fp=<fp>` entry is still dry-run and fingerprinted; same fp = skipped, the night moves down the list; see the queue's header), runs only its dry-run
  command (`DATABASE_URL` = the read-only reader URL; never an apply flag, and a queue entry that carries
  one is refused), writes the full output to `~/crew/data/<YYYY-MM-DD>-<job>.txt`, and prints the counts,
  10 sample rows, the file path, then `APPLY: <exact command for Derik to run by hand>`, then the SUMMARY.
  The checkout needs `npm ci` done (the job scripts import repo modules).
- **cfbd.token, the hand step** (same pattern as probe.token; Derik types the key at a prompt, so it is never in
  argv, shell history or the terminal):

      sudo -u crew-sportsvyn bash -c 'umask 077; d=/home/crew-sportsvyn/crew/secrets; mkdir -p "$d"; read -rsp "CFBD key: " k; echo; [ -n "$k" ] || { echo "empty - nothing written"; exit 1; }; printf "%s\n" "$k" > "$d/cfbd.token.new"; unset k; chmod 600 "$d/cfbd.token.new"; mv -f "$d/cfbd.token.new" "$d/cfbd.token"; stat -c "%U %a %s bytes" "$d/cfbd.token"'

  data-keeper reads it with readToken() (crew/lib/common.mjs: remembered for redaction) and passes it to the job
  as `CFBD_API_KEY`, nothing else. Remove the file to turn it off (the job then exits 4, skipped).
- **data-keeper SKIPPED (exit 4)**: a job dry run that exits 4, or reports anything "not checked", is a
  `skipped: <job> (<reason>)` line - no card, never ticked, not a failure.
- **lobby-probe**: one GET of `/` as the crew probe account, `redirect: 'manual'`, 6 s call timeout inside the 9.5 s
  deadline. It sends the Auth.js session cookie for the URL's scheme (`__Secure-authjs.session-token` on https,
  `authjs.session-token` on http) and the per-session age marker `sv_age` (computed from the token, as
  lib/auth/ageCookie.js does), then reads `data-sv-lobby-error` and `data-sv-lobby-health data-modules data-hidden
  data-hidden-names data-signed-in` from the HTML (components/games/LobbyMain.js, LobbyHealth.js). Error state or any
  hidden module is exit 1; a page that renders signed out, or a redirect to sign-in or /age, is exit 2
  `auth:probe.token` (the token expired or was revoked). It is read only (one GET, nothing stored) and the account
  is excluded from every count, leaderboard and email (migration 150; docs/reports/2026-11-03-probe-exclusion.md).
  Mint or rotate the token on the Mac or the droplet that holds `PROD_DATABASE_URL`, never in a terminal:
  `scripts/crew-probe-account.mjs --prod --apply` once, then
  `scripts/crew-probe-account.mjs --prod --mint-token | ssh <crew host> 'umask 077; cat > ~/crew/secrets/probe.token'`.
  TOKEN EXPIRY: lobby-probe reads a non-secret sidecar `probe.token.expires` (one YYYY-MM-DD) beside the slot,
  never the token, before any request. SUMMARY always ends `token_expires=<date> days_left=<n>`; 1-30 days
  left on an ok lobby = `status=warn reason=token_expiring ... token_days_left=<n> warn=expiring
  fingerprint=probe-token-expiring` (exit 0); no sidecar = `status=warn reason=token_expiry_unknown ...
  fingerprint=probe-token-expiry-unknown` (exit 0); 0 or past = `status=error reason=token_expired` (exit 2,
  no request). Write the sidecar after every mint (and once to backfill) with the READ-ONLY
  `scripts/crew-probe-account.mjs --prod --print-expiry` (the latest session's expires; never the token).
  On considered-cc, as derik in ~/projects/sportsvyn with `set -a && . ./.env.local && set +a`:
    node scripts/crew-probe-account.mjs --prod --mint-token | sudo -u crew-sportsvyn sh -c 'umask 077; cat > /home/crew-sportsvyn/crew/secrets/probe.token'
  THE SIDECAR (install box of #129): /home/crew-sportsvyn/crew/secrets/probe.token.expires, owner crew-sportsvyn, mode
  0600, one line YYYY-MM-DD (UTC). NOTHING WRITES IT AUTOMATICALLY: write it by hand after every mint, and once to
  backfill. --print-expiry's stdout is exactly one YYYY-MM-DD line, everything else is stderr, a refusal is exit 2 with
  no stdout. The line captures the date first and writes only when it IS a date (a failed run never leaves an empty
  or garbage file); it writes a new file and moves it over the old one, so the result is crew-sportsvyn 0600 even
  when a file (e.g. an empty one from an early run) is already there. On considered-cc as derik, in a subshell so
  .env.local does not stay in the shell:
    ( cd ~/projects/sportsvyn && git pull --ff-only && set -a && . ./.env.local && set +a && d=$(node scripts/crew-probe-account.mjs --prod --print-expiry) && echo "$d" | grep -Eqx '[0-9]{4}-[0-9]{2}-[0-9]{2}' && printf '%s\n' "$d" | sudo -u crew-sportsvyn sh -c 'f=/home/crew-sportsvyn/crew/secrets/probe.token.expires; umask 077; cat > "$f.new" && chmod 600 "$f.new" && mv -f "$f.new" "$f"' && echo "probe.token.expires = $d" )
  If the arcade theme is ever off, `/` is the editorial front page with no marker and the probe reports `no_marker`.
- **cfp-locks**: one read-only SELECT through crew_reader (contests, matches, teams); fetches nothing. Lock rule:
  the match's kickoff_at as it is now (a moved kickoff moves the lock), none for a TBD kickoff (flag or
  midnight-ET placeholder) or a postponed game; a club locks at its earliest such game of the round.
- **cfp-status**: fetches ONLY the urls in `~/crew/cfp-status.allowlist.json` (ops copies
  `crew/cfp-status.allowlist.example.json`, which has no live hosts, and fills it after Dec 6). HTTPS GET, no cookies,
  no link-following; `redirect: 'manual'`, and a redirect may go only to a host on the list; espn.com and every
  subdomain refused even if listed; robots.txt honoured (unreadable = host disallowed), and CACHED per host in
  `~/crew/cache/robots/<host>` (`{host, fetched_at, state, body}`; `CREW_ROBOTS_CACHE_DIR` overrides): ok/404 reused
  24 h, a failed fetch cached as `unknown` (host disallowed) for 1 h, never as an allow. A cache hit is not a request.
  Caps (file `caps`, defaults): page 1 MB, page timeout 10 s, 25 fetches (robots.txt fetches included, cache hits not)
  and 90 s per run.
  Every fetch, refusal and cap hit is a JSON line in `~/crew/logs/cfp-status.log` (`CREW_LOG_DIR` overrides).

## The database surface

`scripts/crew-reader-grants.mjs` creates schema `crew_stats` and its views and grants the role
(`--apply` for DEV, `--prod --apply` for PROD). Views used here: `app_errors_v`, `boards_v`,
`retention_ages_v`, `provider_freshness_v`, `provider_errors_v`, `live_matches_v`, `g1_lock_unstarted`, `g2_card_incomplete`, `g3_kickoff_midnight_untbd`, `g4_board_unsettled`, `g5_retention_not_ok` (no email, handle, IP, token, message text or payload).

<!-- fri-2 proof: a crew/README.md-only change runs the full suite. -->
