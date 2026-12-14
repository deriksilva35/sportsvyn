# SPORTSVŶN — week 50 (2026-12-07 to 2026-12-13)
Crew ran 61 times · 0 capped · 3 stuck · $1.48 (-$0.50 vs last week)

Plainly: The Watcher ran 52 times around Derik's deploys and board locks and filed no new tickets; the site was clean all week. The team-colours check timed out twice more on its data provider, the same way it did last week. The Fixer stopped once to ask about the CFP allow-list and Derik said stop there; the CFP status windows have run every day since Dec 8 anyway.

## Fixed
- none by the crew (27 of Derik's own PRs merged this week, #163-#191: The Bracket, The Run, league management).
## Added
- none
## In the Outbox / waiting on Derik
- Install 0 files for sportsvyn (crew_install 3a65b02c, 12-07 08:40) · waiting 6 days
- Install 0 files for sportsvyn (crew_install dca87158, 12-07 09:15) · waiting 6 days
## Sent back or rejected
- none
## Failed, capped or stuck
- SPORTSVŶN Data Keeper · team-colours-recheck failed, CFBD timeout 25000ms · 12-09 02:00 (ab88636d), 12-11 02:00 (b8e0e6d4); also 12-05 and 12-06 last week · 4 runs, ticket bbf73d07 (new, soon) · my read on why: the CFBD call has no retry and a 25 s limit; the 12-07, 12-10, 12-12 and 12-13 runs passed, so the provider is slow some nights, not down. The rule for one error signature in 3+ runs has fired.
- SPORTSVŶN Fixer · relay d7650b17 (12-07 09:05, f6929d39) stopped to ask whether to install the cfp-status allow-list on the droplet · 1 attempt · my read on why: ticket 2ee66ee3 had already been answered "Not now" twice; the Fixer rightly stopped rather than re-doing an ops step. Derik answered "Stop here".
## Decisions Derik made this week (now in agent memory)
- "fix the missing cfp-status.allowlist.json on sportsvyn-droplet (ticket 2ee66ee3)" → Send to the Fixer (12-07)
- Fixer: "Install the allow-list on the droplet (ops step)…" → Stop here (12-07)
- CrewOS card: "SPORTSVŶN cfp-status allow-list missing on sportsvyn-droplet (setup your call)" → Not now (12-09)
## Recommendations
- Ticket 2ee66ee3 (cfp-status allow-list) is still needs-ruling, yet every CFP status window since 12-08 ran (12 clubs read, 0 proposals, runs ef0ab510 … ccee1f79). Close it; the Watcher's log shows the check working.
- Data Keeper: add one retry (or a 60 s limit) on the CFBD call in team-colours-recheck; 4 timeouts in 9 nights (ticket bbf73d07).
- The two "Install 0 files" cards have waited 6 days; they install nothing, so approve or dismiss them to clear the Outbox (3-day rule).
- 27 tickets still status new, 22 of them live-feed and board rows from Oct 28 - Nov 29 that did not recur this week, plus 3 NBA "still scheduled" rows from 12-06 (7371a36f, 4d409185, 928e745d) and BDL MLB 401 (32e3d098, last seen 12-04). A pass to close the old ones would make the open list mean something again.
- Watcher 12-13 nightly: Vercel billing unreachable (C1), cost pace unknown; 12-12: retention overdue (info). Check the Vercel billing read if it repeats.
## Spend
| Agent | Runs | Cost | Cap | Note |
|---|---|---|---|---|
| SPORTSVŶN Watcher | 52 | $1.16 | $87/mo ($0.75/run) | 27 done, 25 nothing; cron, deploy, pre-lock and CFP windows |
| SPORTSVŶN Data Keeper | 7 | $0.32 | $10/mo ($0.30/run) | 5 nothing, 2 stuck (CFBD timeout) |
| SPORTSVŶN Fixer | 2 | $0.00 | — | 1 stuck (asked), 1 nothing |
