@AGENTS.md

## Session hygiene (tue-1, standing)

1. ONE SESSION PER WORKING WINDOW. At the end of each window, or when context
   passes ~50%, write docs/handoff.md (what's live, what's held, the queue,
   open questions for Derik, the next step; under 60 lines), commit it, and
   tell Derik "good time to /clear". Never resume an old session with
   --continue / --resume. A new session starts by reading docs/handoff.md.
2. BACKGROUND WORK REPORTS ONCE, when done. No interim notices, no "still
   running", no "nothing new"; a background-task notification with no new
   information gets no reply. No polling loop shorter than 30 minutes.
3. REPORTS: one box, 25 lines max, outcomes only (shipped / held / needs
   Derik). Details go in a file under docs/reports/ that Derik can ask for.
   Never resend a report.
4. MODELS: builders and gates run on Sonnet (Haiku for pure suite/merge
   steps); only architecture or tricky debugging uses Opus.

## Remote Dev Environment (considered-cc droplet)

This repo is cloned on an always-on DigitalOcean droplet (host: considered-cc,
IP 165.227.30.35, user: derik) at ~/projects/sportsvyn, in addition to the Mac.
The droplet runs Claude Code on the Max subscription, inside tmux, reachable
from phone/laptop/desktop via Remote Control (Claude app -> Code tab).

Rules for any CC session running ON the droplet:
- The droplet is a PULL-ONLY mirror. Origin of truth for commits is wherever
  the work is actively done; use `git pull` to sync, and only push deliberate,
  reviewed work.
- NEVER commit the droplet's regenerated package-lock.json. It was rebuilt on
  Linux and contains platform-specific (linux-x64) native binaries that differ
  from the Mac lockfile. Leave lockfiles out of any droplet commit.
- Do not commit .env / .env.local — secrets were scp'd in and are gitignored.
- node_modules on the droplet is Linux-native; never commit it.

Restart the droplet's Remote Control session for this repo with:
  tmux new -d -s cc-sportsvyn 'cd ~/projects/sportsvyn && claude --remote-control --name sportsvyn'

- Memory: the droplet has 8 GB RAM and the kernel kills anything that exceeds it (a python process hit 6.5 GB on Sep 25 and took this session down). Never load a full table, query result, or large file into memory in python or node. Stream or batch rows, and use LIMIT when exploring data. Image and ML tools (rembg, image resizing, anything that loads a model) belong on the Mac, not the droplet; if they must run here, process one downscaled image at a time.

## PR WORKFLOW (tue-2, standing)

Every change lands through a PR into main. The GitHub check "SPORTSVŶN test suite"
(.github/workflows/tests.yml) IS the suite run: there is no separate local full run.
While building, run the touched tests and `npx eslint <touched>` locally.
- Merge when the check is green AND the Vercel preview for the PR head is READY, with a
  merge commit (how: the merge rule below). Never rebase, never squash;
  main comes into a branch by merge.
- Merge rule (main-crew-gate ruleset is live; classic protection removed):
  For YOUR PRs:
    1) Confirm the required check "SPORTSVŶN test suite" is green on the
       PR head commit.
    2) Merge server-side:
       gh api -X PUT repos/deriksilva35/sportsvyn/pulls/<n>/merge -f merge_method=merge
  MERGE COMMITS ONLY (CrewOS ops, 22 Nov; holds until ops says the new filer is
  installed): every PR lands with a merge commit, via the API PUT above
  (merge_method=merge), the GitHub Merge button, or `gh pr merge <n> --merge`.
  Never squash, never `git merge --ff-only` + push to main. CrewOS files
  migration Approvals cards ONLY from merge commits on main, so a migration that
  lands any other way never gets a card and never gets applied.
  Never use --admin (it skips the check too). If the API merge is refused
  with the check green, stop and report.
- Then wait for production Vercel READY on the merge commit.
- MIGRATIONS (crew-migrate, standing): a migration ships as migrations/NNN_*.sql inside
  the PR, numbered as the next free number on origin/main. If it cannot run in a
  transaction, its first line is `-- crew-migrate: no-transaction`.
  - Never apply a migration to PROD yourself, and never put an apply command in a report.
  - After the merge, CrewOS files an Approvals card, Derik taps it, and crew-migrate applies it.
  - A migration PR needs Derik's approving review on GitHub before it merges. Stop at green
    and ask him; the merge rule above waits for that review.
- STACKED PRs: when a PR's base is another PR's branch, retarget it to main
  (gh pr edit <n> --base main) BEFORE merging the base PR, or merge the base
  without deleting its branch. Deleting the base branch on merge CLOSES the
  stacked PR, and a closed PR cannot be retargeted; it has to be reopened as a
  new PR from the same branch. Receipt, 29 Oct (thu-4): #68 sat on #67's branch,
  #67 merged with its branch deleted, #68 closed, re-filed as #69.

THIS DOES NOT LOOSEN "THE SUITE IS THE WHOLE SUITE" below; it moves where it runs. The CI
check is the full suite on the PR's merge tree, before the merge, so the rule holds: a green
scoped run is still nothing, the baseline is still zero, and `git add` the new tests before
pushing (CI runs tracked files). scripts/suite.sh remains the way to run the whole suite by hand.

## THE SUITE IS THE WHOLE SUITE, and it is the default

ANY RELAY THAT MERGES RUNS THE FULL SUITE BEFORE THE MERGE (since tue-2: the PR's CI check; see PR WORKFLOW above). Not after it, not
on the touched directories, not on the files the relay opened - THERE IS NO
TOUCHED-DIR SHORTCUT, and the same applies to any relay that commits or deploys.
With env sourced:

    scripts/suite.sh        # or: npm test

scripts/suite.sh holds the host-wide suite lock (~/.sportsvyn-suite.lock, flock):
sessions on this host share DEV and 8 GB of RAM, so two full suites never run at
once. A second run waits up to 10 minutes and names the holder; it sources
.env.local, runs `node --test $(git ls-files '*.test.mjs')` from its own worktree,
passes extra args through, prints the wall-clock and exits with node's code. The
bare `set -a && . ./.env.local && set +a && node --test ...` form is for SCOPED
runs only, never the gate.

Before the merge, because a suite run after it has nothing left to decide: the
branch is already in main and the only remaining move is a revert. The run is the
gate, so it happens while the gate can still be shut. "Full suite" is the floor,
and a relay that reports a green scoped run has reported nothing at all about the
tree it is merging into.

A BASELINE IS ZERO. Not "zero new", not "the same failures as yesterday" - zero.
A red test that is left red because it was red before is a test nobody will ever
read again, and the four receipts below all began as somebody's "pre-existing".
Where a failure is a fixture or data gap rather than a defect, the fixture is
fixed in the test's own before(), with the cost of that repair written down.

WHY, with the receipt. `lib/legal.test.mjs` - the guard that no user-facing string
names a data vendor - went red in 985808c and stayed red through FOUR commits,
because every relay in between ran the suite on the directories it had touched and
lib/ was never one of them. The test that exists precisely to catch a slip nobody
is looking for is the test a scoped run is guaranteed to skip: it lives nowhere
near the code that breaks it. That is the whole point of it.

AND IT WAS NOT THE WORST ONE. The first full run written under this rule found
three more asleep, the oldest by eighteen days: `app/my/myLayout.test.mjs` pinned
the literal `Board 1 - locks ...` and 1f84f68 (5 Sep, "board number is computed,
never a typed '1'") made the number data. Two others in
`components/pickem/pickemBoardV2.test.mjs` had typed kickoffs - '2026-09-18',
'2026-09-20' - future on the day they were written and past five days later, so
"2 still open" became "all locked" with nobody watching. A fixture asserting
something about OPEN games is written relative to now, or it is a dated cheque.

TWO MORE WERE DATA. One got a fixture; the other turned out to be the ASSERTION.
`lib/gridiron/topicEnvelope.test.mjs` wanted a populated NFL envelope from a
database whose NFL anchor season had ONE played game; its before() seeds three
finals in week 99 - outside any real schedule, so a parallel weekly-board fixture
cannot find them - and its after() asserts its own teardown.

`lib/fantasy/leagueShare.test.mjs` is the other one, and it is the better lesson:
A RED GUARD IS NOT ALWAYS A BROKEN FIXTURE - SOMETIMES THE GUARD IS WRONG. It
asserted migration 085's invariant ("every owned draft_config has an owner row")
across the whole table, and DEV held 46 without one. The first fix was a fixture
that re-applied 085's backfill in before(). Then a READ-ONLY COUNT ON PROD said
75 there, and NOT ONE of them a league: every single one comes from
startCustomDraftFor ('manual') or startTrackerDraftFor ('tracker'), which build
one reader's own draft room - no franchise to claim, never listed by getMyLeagues
(fantrax-only), and the owner is resolved from draft_configs.user_id directly, so
nothing is broken for anybody. Every FANTRAX config on PROD has its row.

So the invariant is scoped to `source = 'fantrax'` and the backfill is gone. GO
AND MEASURE THE OTHER DATABASE BEFORE REPAIRING THIS ONE: the fixture would have
written 75 rows into PROD that the product never creates, and it had already
written 40 into DEV, which were removed. The rule that survives is that a fixture
which repairs data is a fixture that can no longer see a defect - so reach for it
only once you know the data is genuinely wrong.

The rule is therefore about REACH, not about cost. Scoped runs are fine while
iterating - run lib/october/ forty times while writing lib/october/. But the run
that decides whether something ships is the one that has to see the files this
relay never opened, and that is the full suite. Sourcing .env.local is part of
the gate: without it ~128 tests fail for want of a connection string, and a relay
that reads those as noise has taught itself to read real failures as noise too.

TWO WAYS THE GATE LIES, both met while writing it:

- `git ls-files` LISTS TRACKED FILES. A test file written this relay and not yet
  added is not in the run, and the run is green because the new test was never
  executed. `git add` the new tests BEFORE the gate run, or the guard you just
  wrote guards nothing.
- LINT AND THE SUITE USED TO RACE. The mount tests write and unlink real .mjs
  stub files; eslint walking the tree at that moment died on an ENOENT for one
  that existed a millisecond earlier, and a suite killed mid-run left the stubs
  behind in app/ and components/ where the next lint counted them as thirty new
  problems. Both are fixed at the cause rather than by sequencing:

## MOUNT-TEST STUBS LIVE IN test-tmp/

A test that stubs `next/link`, a `.css` import or a server action writes a real
file. Every one of those goes through `stubPath()` from lib/testing/stubDir.mjs,
which puts it in `test-tmp/` at the repo root - eslint-ignored (eslint.config.mjs)
and git-ignored - and never next to the test. The test still creates and removes
its own stubs; what changed is that a leftover lands somewhere that costs nothing
and a linter never walks the directory at all.

The name carries the pid, because `node --test` gives each test file its own
process and four different files each wanted a stub called `__css_stub.mjs`. Next
to the test those were four paths; in one directory they would have been one file
and a race.

## A KILLED TEST RUN SKIPS ALL OF ITS TEARDOWN

After killing a test run, sweep DEV for EVERY fixture prefix the suite creates
(leagues, contests, matches, teams, users), not just the table you expect. A
killed run skips all of its teardown.

    set -a && . ./.env.local && set +a && node scripts/dev-orphan-sweep.mjs

It lists, by the tests' own conventions, and deletes nothing. The receipt, 25
Sep: a suite stopped mid-file left pickem.test's league, teams, matches and
contest on DEV; the check after the kill looked only for sentinel MATCHES, found
none, and the next full run failed on a duplicate league slug.

## NO SILENT FINISHES: CHECK A BUILDER'S BRANCH BEFORE TRUSTING IT

When a delegated builder reports "finished", or goes quiet for 20+ minutes,
check its branch before trusting the report:
  - committed?            `git -C <worktree> status --short` is clean, HEAD has the work
  - pushed?               `git rev-parse origin/<branch>` equals the worktree HEAD
  - suite on THIS tree?   a full-suite run on the current HEAD (after any rebase), not an older one
  - shots?                the files it names exist, and they show the current build
If any is missing, take the work over and finish it: commit, rebase, run the
suite, push, re-shoot. Do not wait for the builder to resume.

THE RECEIPT, 1 Oct (thu-23): two builders reported "completed" while their
work sat staged and unpushed. Survivor P0 was one of them, with a hard
deadline: its late-entry and path-strip commit existed only locally, with no
suite run on it. The branch check found it, the parent finished it, and it
merged. A "done" that was never pushed would have sat until the deadline
passed.

## Commit hygiene: what never gets staged, and what scripts/ is for

THE NEVER-STAGE LIST is short and it is about generated or secret files, not
about directories:
  package-lock.json   regenerated on Linux here; differs from the Mac lockfile
  .env / .env.local   scp'd in, gitignored
  node_modules        Linux-native on this host
  next.config.mjs     per Derik's standing instruction
  ios/                per Derik's standing instruction

`scripts/` IS NOT ON THAT LIST and never has been - 44 .mjs files are tracked
there already. Committing an ops script is the normal case, not an exception.
What stays OUT of git is the throwaway: one-shot probes, verification queries
and apply-scripts belong in the session scratchpad, because a script written to
answer one question on one evening rots into a trap the moment the schema moves.
The test is reuse, not size: if it will be run again on a future slate, it
belongs in scripts/; if it answered today's question, it does not.

ANY SCRIPT IN scripts/ THAT REACHES PROD MUST READ ITS CREDENTIAL FROM THE
ENVIRONMENT. `neon(process.env.PROD_DATABASE_URL)`, never an inline connection
string, and never a URL pasted into a default argument. Source with
`set -a && . ./.env.local && set +a` and let the process inherit it; no secret
on a command line, ever. A committed script with a credential in it is a leak
that survives every future clone.

## A read-only guard is proven only by a failed write probe

A read-only guard is proven only by a failed write probe through the app's own
driver.

The receipt, 25 Sep: a PROD URL with
`?options=-c default_transaction_read_only=on`, on the direct 5432 host, was
meant to make a dev server safe to point at PROD. Through Neon's HTTP driver -
the one lib/db.js uses - the option was ignored: `SHOW default_transaction_read_only`
said `off`, and a `CREATE TEMP TABLE` probe succeeded. A guard checked any other
way would have been believed.

## jsonb `||` is SHALLOW, and it appends to arrays

Two production defects this month, both from the same operator:

  **final_seen_at wiped, 14 Aug.** `gameDetail.js` wrote
  `metadata || '{"detail":{at,final}}'`. The merge is one level deep, so the
  whole `detail` object was replaced and the `final_seen_at` a *different*
  writer had nested into it was deleted on every detail fetch. The slate lost
  its flap immunity and nobody noticed, because the alarm compared two non-null
  readings and a wipe-to-null never pairs.

  **A 65th board entry, 15 Aug.** The Daily's close job tried
  `board || jsonb_build_object('__perfect', ...)`. `board` is an ARRAY, and
  `array || object` APPENDS:

      '[{"id":1}]'::jsonb || '{"__perfect":{...}}'::jsonb
        -> [{"id":1},{"__perfect":{...}}]

  The perfect lineup — carrying every player's score — would have become a
  player row. Caught before shipping only because the shape was checked.

THE RULE. Merging into a NESTED key means writing the nesting out explicitly:

    metadata || jsonb_build_object('detail',
      COALESCE(metadata->'detail','{}'::jsonb) || <incoming>::jsonb)

and if a sibling key must survive an incoming write that could carry it,
re-assert it after the merge. Never `||` an object onto a value you have not
confirmed is an object — check the shape, or give it its own column.

## Migration numbering

Migration numbers are assigned at transcription time as
(highest existing file in migrations/) + 1. Never carry a number from a draft,
scratch file, or prior session note - those rot as the tree advances. Scan the
target objects against the migrations between the number you expect and the
actual highest before applying; do not assume the repo matches the plan.

THE LEDGER (sun-18 item 4). Each database records what it has had in
`schema_migrations` (number PK, name, checksum = sha256 of the file bytes,
applied_at, applied_by, ledgered_at, note), created by the
`*_schema_migrations.sql` migration (128 as numbered for after Tuesday's 126
and 127; it is found by that suffix, so renumbering is a file rename).
`scripts/apply-migrations.mjs` is the only way a migration goes on:
- EVERY run refuses if two files in migrations/ share a number, whatever was
  asked for. The one exception is 081 (081_news_items + 081_news_feeds_seed),
  grandfathered as ONE unit of two files, checksummed together; a third 081
  file, or any other duplicate, is refused (lib/migrations/ledger.mjs).
- Per requested file: in the ledger with the same checksum -> skipped;
  with a DIFFERENT checksum -> REFUSED before anything runs. A migration that
  ran somewhere is never edited: the change goes in a NEW file.
- Otherwise the file and its ledger row commit in ONE transaction. A file's
  own top-level BEGIN/COMMIT (120, 122) are folded into that transaction; a
  file Postgres will not run in a transaction (117, CREATE INDEX
  CONCURRENTLY) runs statement by statement with the row written after the
  last, so a failure part-way leaves no row and the idempotent file is
  re-run.
- `--status` lists applied / pending / CHANGED / ledger-only, read-only.
- No ledger table on the target -> the ledger migration is applied first
  and records itself. A request for an OLDER migration on a target whose
  ledger has no backfill is refused (`--fresh` only for a brand-new DB):
  it means `scripts/migrations-backfill.mjs` has not run there yet.
- seed_argentina_dev.sql / teardown_argentina_dev.sql are unnumbered and
  DEV-only: runnable by exact name, never ledgered, refused on PROD.

`scripts/migrations-backfill.mjs` (`--prod` for PROD, dry run by default)
checks every pre-ledger migration's objects against the catalog, SELECT
only, before it writes rows (applied_at NULL, note 'backfilled ...'). Run it
once per database; after that, a new migration goes on ONLY through
apply-migrations.mjs, never pasted into a console, or the ledger stops being
true.

## Gridiron datetime / timezone boundary (lib/gridiron/ingest.js)

Provider datetimes for the NFL/CFB feeds pass through ONE module,
lib/gridiron/ingest.js:
- Raw `new Date(providerString)` on a provider datetime is FORBIDDEN outside
  that module. Always call toUtc(dateTimeStr, dateTimeUtcField, provider).
  SportsData strings are US-Eastern local with no offset ("2025-09-04T20:20:00")
  and parse 4-5h wrong naively; BDL/CFBD are already UTC 'Z' but still route
  through toUtc() so the boundary stays in one place.
- Ad-hoc `AT TIME ZONE` SQL for provider time conversion is FORBIDDEN outside the
  exported easternLocalToUtc() helper (the single sanctioned ET-local -> UTC
  conversion, done DST-aware in Postgres).

## The native app's config is NOT in this repo

The shipping iOS container (Capacitor config, Xcode project, start URL, UA
token) lives in the Mac's native repo. This repo's `capacitor.config.ts` and
`ios/` stub were dead copies - they said the app starts at /app, while the
shipping binary starts at `/sim?shell=sim-app` - and were deleted on 28 Sep
(G-FIX). Comments in app/app/page.js and proxy.js that cite
capacitor.config.ts describe that dead copy. For anything about what the
binary loads or sends, ask the Mac relay; do not recon it from here. Two
settings the web side depends on live there: `server.appendUserAgent`
('SportsvynApp/1', lib/shell/constants.js) and `errorPath: 'error.html'`
(www/error.html here). The app icon the monogram is traced from is kept at
lib/brand/fixtures/AppIcon-512@2x.png.

The start URL is handled in proxy.js step 0b: `/sim?shell=sim-app` -> 307
/games with the sv_shell cookie set, so a cold launch paints Games first.

## MLB postseason: the advance runs itself (tue-2)

THE ROUND IS NOT IN THE FEED. BDL lists postseason games with no round, so
`matches.stage` is written by `scripts/mlb-postseason-import.mjs` from the
stored seeds (team_records.playoff_seed, 3v6/4v5 = Wild Card, and so on). The
same run opens what hangs off a round: October's day cards, The Run's rounds
and the Pick'em series boards. Nothing about a new round appears until it runs.

WHAT RUNS: `services/mlb-advance` (user units, like the poller) - the import
with `--prod --apply <year>` through the prod preload, FROM THE DEPLOYED RELEASE
(~/deploy/sportsvyn/current, see "Droplet services run a deployed commit"), not
the working checkout: a fix to the import reaches the advance only once it is
deployed. Idempotent; no standings
import (the seeds are final once the postseason starts - refresh them by hand
with `scripts/mlb-standings-import.mjs --prod --apply <year>` only if they were
never finalised).

WHEN:
- the live poller, when an ET day's LAST MLB postseason game goes final
  (nothing else that day live or still to play; doubleheaders count), starts
  `sportsvyn-mlb-advance@event` five minutes later via a transient
  `systemd-run` unit named for the day (lib/mlb/advanceKick.js) - once per day;
- `sportsvyn-mlb-advance.timer` at 10:00Z daily starts `@timer`, the safety net.
A lock ($XDG_RUNTIME_DIR/sportsvyn-mlb-advance.lock) keeps runs from overlapping.

READING IT: one line per run -
    journalctl --user -u 'sportsvyn-mlb-advance@*' -o cat | grep '\[mlb-advance\]'
    [mlb-advance] event staged 12 / opened {october days 3, run rounds 1, boards 1} / refused 41 / unplaced none
`refused` is BDL's placeholder games for series not yet decided (clubs "UNK") -
expected, they come in as the bracket fills. `opened` is what this run created.

IF THE PUSH ARRIVES ("Postseason import: <series> unplaced", also emailed): a
series with two KNOWN clubs got no round. The only cause seen so far is stale
seeds - check them, then rerun by hand:
    set -a && . ./.env.local && set +a
    node scripts/mlb-standings-import.mjs --prod 2026            # dry run: are the twelve right?
    node scripts/mlb-standings-import.mjs --prod --apply 2026     # only if they were wrong
    DATABASE_URL="$PROD_DATABASE_URL" node scripts/mlb-postseason-import.mjs --prod --apply 2026
These hand runs use the working checkout (cd ~/projects/sportsvyn) - make sure
it is on the commit you mean. The last command's DATABASE_URL is required (fa80e73): the import opens days,
rounds and boards through lib/db.js, and without it they would be looked for on
DEV while the stages land on PROD. A run that did not apply says
"DID NOT APPLY" or "REFUSED" in the journal and emails the tail of its output.

## CFP: the two daily checks (cfb-advance, 6 Dec 2026, standing through the final)

`sportsvyn-cfb-advance.timer` runs the job at 13:00Z AND 20:05Z (12:05 PT). Besides the import, every
run reads PROD for CFP games CFBD has listed (matches with a cfbd_game_id, cfb POST) and puts the count
on its journal line: `... / cfbd cfp games N` (`OVERDUE` once past the deadline).
1. NOT LISTED: CFP_LISTING_DEADLINE (lib/football/advance.js; 2026 = Thu 10 Dec 12:00 PT). At/after it
   with none listed, the job pushes + emails Derik "CFP games still not in CFBD - run manual fallback",
   ONCE PER ET DAY until they appear. It NEVER inserts. The fallback is run BY HAND (Derik or a session):
       set -a && . ./.env.local && set +a
       node scripts/cfp-manual-schedule.mjs <games.json> --prod            # dry run
       node scripts/cfp-manual-schedule.mjs <games.json> --prod --apply    # undo file first
       DATABASE_URL="$PROD_DATABASE_URL" node scripts/cfb-postseason-import.mjs --prod --apply 2026
   games.json: the 11 announced games (kickoffs with offsets, venues, bowls); the 2026 schedule is in
   docs/reports/2026-12-06-cfp-launch.md. CFBD rows later adopt the manual rows in place
   (lib/gridiron/manualAdopt.js), so a round built on them keeps its match ids.
2. RD 1 OPENED: the run that creates the first_round Run contest pushes + emails Derik "CFP Rd 1 open -
   turn on RUN_CFP_LOBBY". The job does NOT flip the flag (that needs a Vercel token and a production
   redeploy from the droplet): Derik, or a session he asks, sets RUN_CFP_LOBBY=on in Vercel production
   and redeploys. Until then the round is open by link only.
Read them:  journalctl --user -u 'sportsvyn-cfb-advance@*' -o cat | grep '\[cfb-advance\]'

## Droplet services run a deployed commit, not the checkout (sun-12 item 7)

The live poller, the daily tick and the MLB advance run from
`~/deploy/sportsvyn/current` -> `releases/<sha>`, a detached, locked git worktree
pinned to one commit, with node_modules hardlinked from the main tree and
`.env.local` read from the main tree. A restart starts the DEPLOYED commit,
never whatever ~/projects/sportsvyn has checked out. Units are capped
(poller MemoryMax=512M; it peaks under 100 MB).

AFTER A MERGE, "restart the poller" MEANS DEPLOY:

    cd ~/projects/sportsvyn && git pull --ff-only
    scripts/deploy-poller.sh origin/main      # build, switch, restart, prove
    scripts/deploy-poller.sh --rollback       # if the proof or the next poll looks wrong

A bare `systemctl --user restart sportsvyn-live-poller` restarts the SAME
release; it ships nothing. The script refuses a commit not on origin/main
(--force overrides), prints the poller's own `live-poller starting: ... head=<sha>`
journal line as proof, exits 1 if the head is wrong, and keeps three releases.
Runbook, first install and journal reading: docs/ops/poller-deploy.md.

## A REJECTED Data Keeper job: this repo writes the `rejected:` line (CrewOS ops, 2 Dec, standing)

When Derik REJECTS a Data Keeper card (AVLIS), THIS session writes the rejection into
docs/crew/data-queue.md, in a small PR of its own, exactly as that file's header describes:
under the job's entry, `  - rejected: <YYYY-MM-DD> fp=<12 hex>`, with the date of the rejection and
the fp from the `fp=` on that night's SUMMARY line (the card carries it). No fp only if the job must
not run at all until the line is removed. Merge commit, as always. The Data Keeper cannot edit the
queue and takes no arguments, so without this line it re-files the same job every night (receipt:
2000-2001, Nov 8 - Dec 2, #133). A job that turns out to be already applied is ticked instead, with a
`done:` line.

SAME FOR `blocked:` (dk-skip-failed-job, Dec 4). When the Data Keeper prints `BLOCK: <job> failed 3 nights
running ...` (its ticket quotes it), THIS session writes the quoted `  - blocked: <date> failed <n> nights (exit <code>)`
line under that job in docs/crew/data-queue.md, in a small PR, merge commit. The script skips a blocked job
without running it until the line is removed; remove it (small PR) once the job's script is fixed.

## Dev and preview servers bind 127.0.0.1 ONLY, always (security, 7 Dec 2026)

This droplet has a public IP. A `next dev` / `next start` on the default host listens on every interface
and is reachable from the internet (CrewOS flagged :3923 on 7 Dec). Every dev or preview server -
`npm run dev`/`npm start` (both pass `-H 127.0.0.1`), a bare `npx next dev -p <port>`, and every builder or
screenshot script - is started with `-H 127.0.0.1`. Check after starting:
    ss -ltnp | grep <port>      # must show 127.0.0.1:<port>, never 0.0.0.0 or *
Stop it by its PID when the relay is done. A builder brief that starts a server must say this.

## Processes on the shared droplet

Never kill processes by name or pattern (pkill -f, killall). Stop only processes this session started, by their PID. All projects share this droplet.

## CI: what counts as docs

Any file a test reads is code for CI's purposes, regardless of extension or folder.
