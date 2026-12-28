# SPORTSVŶN — week 52 (2026-12-21 to 2026-12-27)
Crew ran 49 times · 0 capped · 0 stuck · $1.12 (-$0.45 vs last week)

Plainly: SPORTSVŶN's Watcher checked the site, scores and boards 42 times this week and found one real problem: on Boxing Day an NBA game was still listed as "scheduled" eleven minutes after tip-off, and it filed a ticket. The team-colours recheck ran clean every night. You merged six of your own pull requests on the 26th and 27th; the crew opened none. Two empty install cards and an old setup ticket are still waiting on you.

## Fixed
- none by the crew (Derik merged PRs #216–#221 on 2026-12-26/27: NFL practice rounds, Submit six button, run preview sets, Scores landscape board; not crew work)
## Added
- none
## In the Outbox / waiting on Derik
- Install 0 files for sportsvyn (crew_install 3a65b02c) · waiting 20 days
- Install 0 files for sportsvyn (crew_install dca87158) · waiting 20 days
- SETUP: cfp-status allow-list missing on sportsvyn-droplet (ticket 2ee66ee3, needs-ruling) · waiting 21 days
## Sent back or rejected
- none
## Failed, capped or stuck
- Watcher · deploy run 2026-12-26 14:10 PT found G1: NBA Dec 26 IND-UTA still scheduled 11 min past kickoff (board open) · confirmed on re-run, ticket 50e8ddec filed (soon), run_events error 1 · my read on why: the game-status poller again did not flip a game to live at tip-off, the same shape as the G1 tickets from Oct 28, Nov 1, Dec 6/7 and Dec 14 (all still status new).
- Runs 7ec5978b (cron 2026-12-17 02:00) and 04075518 (cron 2026-12-20 02:00) are still status running in the runs table; nothing ran away, they were never closed.
## Decisions Derik made this week (now in agent memory)
- none
## Recommendations
- Close ticket 2ee66ee3 (cfp-status allow-list, needs-ruling since 2026-12-06): cfp-status windows ran 13/13 hosts every day this week, so the allow-list is in place.
- Close ticket bbf73d07 (team-colours recheck CFBD timeout): Data Keeper ran the recheck clean all 7 nights (rows 18, would_change 0).
- The G1 "still scheduled past kickoff" signature has now fired 9 times since Oct 28 with 31 SPORTSVŶN tickets in status new; either hand G1 to the Fixer (0 runs this month) or triage the ticket list in one sitting.
- Data Keeper writes no runs.summary.log_line (6 of 7 runs fell back to "no log line"); the Watcher's 12-27 17:00 cfp-status run did the same.
- Reject or approve the two "Install 0 files" cards from 2026-12-07; they carry nothing and have sat 20 days.
## Spend
| Agent | Runs | Cost | Cap | Note |
|---|---|---|---|---|
| Watcher | 42 | $0.97 | $87.00/mo | month to date $4.92; 25 done · 17 nothing |
| Data Keeper | 7 | $0.15 | $10.00/mo | month to date $0.85; all 7 nothing |
| Fixer | 0 | $0.00 | none set | no runs |
