# SPORTSVŶN — week 51 (2026-12-14 to 2026-12-20)
Crew ran 68 times · 0 capped · 3 stuck · $1.57 (+$0.09 vs last week)

Plainly: The Watcher ran 61 times across nightly, board, deploy and CFP windows and found the site healthy; the board and CFP checks were quiet all week. Two things kept failing: the Data Keeper's team-colours check timed out on its college-football source twice more (now seven times since Dec 5), and on Dec 14 and 15 the Watcher saw a couple of server errors after a deploy and then could not reach Vercel's logs to look. Derik shipped two database changes through the crew's approval path, and a stale setup question from Dec 6 is still waiting on his ruling.

## Fixed
- none

## Added
- none (26 PRs merged this week were Derik's own, outside the crew)

## In the Outbox / waiting on Derik
- Install 0 files for sportsvyn (crew_install card, empty) · waiting 13 days
- Install 0 files for sportsvyn (crew_install card, empty) · waiting 13 days
- SETUP: cfp-status allow-list missing on sportsvyn-droplet (ticket 2ee66ee3, needs-ruling) · waiting 14 days

## Sent back or rejected
- none

## Failed, capped or stuck
- Data Keeper · team-colours recheck, CFBD timeout after 25 s (ticket bbf73d07) · 2 stuck this week (Dec 16, 18), 7 since Dec 5; 2 more runs (Dec 17, Dec 20) left in status "running" with no final message · my read on why: the source is slow at 02:00 PT and the 25 s limit is too tight; the "running" rows are the same failure without a close.
- Watcher · deploy-trigger run Dec 14 16:40 ended stuck with final message "unused" · 1 · my read on why: the deploy trigger fired on a deploy that had nothing to check and the run closed badly rather than as nothing.
- Watcher · vercel-errors check timed out reaching vercel.com Dec 15 (2 attempts, ticket 006ac205), after 2 production 5xx on / post-deploy (ticket 7a35209c) · 1 · my read on why: Vercel's log API was slow that hour; the 5xx did not recur on later runs.

## Decisions Derik made this week (now in agent memory)
- Database change 163_coins_drum → approved and published (Dec 14)
- Database change 164_coin_mint_seq → approved and published (Dec 14)

## Recommendations
- Raise the Data Keeper's CFBD timeout (or retry once after 60 s) and close runs 7ec5978b and 04075518 that are still "running"; seven timeouts on one job is a rule, not bad luck.
- Rule on ticket 2ee66ee3 (cfp allow-list): the CFP windows have run every day since Dec 8 without it, so I'd close it.
- Three new G1 tickets (NBA Dec 14 games still "scheduled" past kickoff) join 20 older live-feed tickets that are all still status new; a sweep to close the stale ones would make the open list readable again.
- The two "Install 0 files" cards are empty; send them back so the Outbox shows only real work.

## Spend
| Agent | Runs | Cost | Cap | Note |
|---|---|---|---|---|
| Watcher | 61 | $1.35 | $97/mo project | 7 cron · 13 board · 22 deploy · 19 cfp-status; 1 stuck |
| Data Keeper | 7 | $0.22 | $97/mo project | 3 nothing · 2 stuck · 2 left running |
