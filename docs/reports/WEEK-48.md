# SPORTSVŶN — week 48 (2026-11-23 to 2026-11-29)
Crew ran 37 times · 0 capped · 0 stuck · $1.28 (+$0.05 vs last week)

Plainly: The Watcher checked the board thirty times and the site, deploys and app errors were clean every time. What it kept finding was feed trouble: a sports-data provider has refused baseball requests every night since last Sunday, and Premier League matches froze on the board on Monday and again on Sunday, so it filed four new tickets. The Data Keeper ran its dry run every night and kept quiet about the backfill as asked. Twenty-one tickets are now sitting open with no ruling, and that pile is the thing to deal with.

## Fixed
- none
## Added
- none (no PRs opened or merged in sportsvyn this week)
## In the Outbox / waiting on Derik
- none
## Sent back or rejected
- none
## Failed, capped or stuck
- none (5 run_events errors, all from the Watcher's nightly provider-health check: BDL MLB plays/lineups 401 on 11-24, 11-25, 11-26, 11-27, 11-28 and 11-29, each deduped to ticket 32e3d098; every run finished done)
## Decisions Derik made this week (now in agent memory)
- none (no briefs asked or answered; the Data Keeper did not re-ask about backfill 60919d73)
## Recommendations
- Same error signature 6 nights running (3+ rule): SPORTSVŶN Watcher · provider-health regression · BDL 401 on mlb/v1/plays and mlb/v1/lineups · ticket 32e3d098 (status new since 11-22). A 401 is a key or plan problem on the provider's side, not a feed stall; check the BDL key (slot bdl.sportsvyn) or the plan, then close the ticket.
- New tickets this week, all status new: d14167a6 G6 EPL 40347 frozen 121 min (11-23); b8528650 G4 contest 170 (epl_weekly_5) board unsettled 9 h after last final (11-24); ec6da55f G6 four EPL matches 40353–40356 frozen 26 min (11-29); f78d41c8 G6 EPL 40357 frozen 31 min (11-29). The 11-29 freezes cleared on the next run.
- 21 tickets are status new with no ruling (oldest from 10-28). The G6 freeze rule files one per match and none has been closed; rule on it once (close the stale ones, or raise G6's frozen-minutes bar so half-time pauses stop tripping it) so the Watcher stops adding to the pile.
- Data Keeper wrote no log line on 2 of 7 runs (11-24, 11-29; summary present but no log_line key); CREW-LOG reads "no log line" for those two. Its other five log lines use three different shapes; one fixed shape would help.
- The Watcher's nightly cost-pace read was partial on 11-28 ("partial cost pace"); same Vercel billing read as prior weeks.
## Spend
| Agent | Runs | Cost | Cap | Note |
|---|---|---|---|---|
| SPORTSVŶN Watcher | 30 | $1.05 | $0.75/run · $35/mo | 17 done · 13 nothing; 4 new tickets |
| SPORTSVŶN Data Keeper | 7 | $0.23 | $0.30/run · $10/mo | 7 done; backfill dry run daily, 1119 rows would change |
| Project | 37 | $1.28 | $45/mo | $5.29 month to date (12%); Console sportsvyn workspace unreadable (API 401) |
