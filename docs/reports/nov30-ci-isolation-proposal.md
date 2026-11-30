# CI: a PR's migrations never persist on the shared "ci" branch (proposal, 30 Nov)

## Problem
tests.yml step "Migrations this change adds, on the ci branch" applies a PR's new
migrations to the shared "ci" Neon branch (br-holy-math-aprgywm8) and nothing removes
them. An unmerged or renumbered PR leaves tables and ledger rows behind (152/153 from
#114 at 19:10Z today; 147/148 since the 20 Oct fork). Today's red main was NOT caused
by this (see PR #115: a settle sweep race), but the drift is real and will bite the
first PR whose migration conflicts with a leftover.

## Proposal: one Neon child branch per CI run
1. New step after "The database is the ci branch": create `ci-run-<run_id>-<attempt>`
   with parent = the ci branch, via the Neon API (curl, secrets NEON_API_KEY +
   NEON_PROJECT_ID; no new npm dep). Copy-on-write, a few seconds. Read its pooled
   connection URI from the response and export it as DATABASE_URL to $GITHUB_ENV
   (masked with ::add-mask::).
2. The existing host guard runs against the CHILD url (still refuses DEV/PROD hosts).
3. PR migrations + full suite run on the child, unchanged.
4. `if: always()` step deletes the child. A daily scheduled job deletes any
   `ci-run-*` older than 6 h (a cancelled/killed runner skips the always() step).
5. PUSH TO MAIN: after a green suite on its child, apply the merged migrations to
   the PARENT ci branch, so the parent tracks main and nothing else. That is the
   only writer of the parent.
6. Keep suite.lock + the single runner: the DB is isolated, but the 8 GB droplet is not.
7. Guard test (lib/testing/, like ciDocsOnly.test): the workflow's suite step never
   sees the parent URL, and the delete step is `if: always()`.

Rejected: rolling back after the run. The suite runs across many connections
and processes, so there is no single transaction to roll back. Down-migrations
don't exist (UNDO comments only).

## Needs Derik
- A Neon API key, stored as the GitHub secret NEON_API_KEY. The project id is not
  a secret.
- The ci branch reset, which is already waiting on his yes. After the reset the
  parent is main's schema; it needs a one-time apply of 151.
- Neon plan: one extra branch at a time plus a few minutes of compute per run.
  Check the plan's branch limit.

## Estimate
About 3 h, one PR:
- workflow steps: 1 h
- sweeper job: 0.5 h
- guard test: 0.5 h
- a deliberate migration PR to prove that the child gets it and the parent does not: 1 h
