# SPORTSVŶN — week 49 (2026-11-30 to 2026-12-06)
Crew ran 76 times · 0 capped · 5 stuck · $1.96 (+$0.68 vs last week)

Plainly: A heavy build week for Derik (50 of his PRs merged, six database changes approved) and a busy one for the Watcher, which ran 67 times around boards and deploys and found the site clean almost every time. The Data Keeper had a bad week: its nightly check failed four nights running, first on a setup problem that Derik's fixes cleared, then twice on a slow college-football data source. The one Fixer relay stopped on Derik's "Stop here", so nothing was fixed by the crew itself.

## Fixed
- none merged by the crew (the one Fixer relay, 12-04, stopped on Derik's ruling "Stop here"; it changed nothing). Fixes Derik merged for crew problems: #133 Data Keeper never re-files a rejected job (12-02), #146 team-colours dry run exits 0 without a CFBD key (12-04), #147 Data Keeper v1.5.4 skips a failing job instead of a setup error (12-04), #148 scripts run only from the pinned keeper checkout (12-04), #154 cfp-status allow-list in the repo (12-06), #117 Watcher fixes: MLB probe gate, EPL live_changed_at, G4 settles grace (11-30), #129 probe-expiry sidecar (12-01)
## Added
- 50 PRs by Derik merged 11-30 to 12-07 (#107, #112, #113, #115–#161): The Run CFP and NFL (#120, #126–#128, #132, #138–#144, #159), league types 1 and 2 (#150–#152, #155), Watcher v1.5.10–v1.5.12 (#122, #123, #129, #131), Data Keeper v1.5.3–v1.5.4 (#133–#135, #146–#148), CFP fallback, status and advance (#153, #154, #158, #161), npm 11 lockfile and CI (#136, #137)
- 6 database changes published: 154_g4_settles_grace, 155_players_bdl_ncaaf_id, 156_player_status (11-30), 157_league_scope (12-04), 158_league_invites, 159_league_join_attempts (12-06)
- 3 PRs open at week end: #114 coins-2 (held, 11-30), #162 dev servers bind 127.0.0.1 (12-07), #163 The Bracket CFP screens (12-07)
- Week 48 report #111 merged 11-30
## In the Outbox / waiting on Derik
- none
## Sent back or rejected
- daily-season-backfill-2000-2001: 1119 rows · 4 rejected dry runs (10-22, 10-24, 11-07, 11-12) hand-closed 11-30 ("hand step: closed, not run") · the Data Keeper kept re-running the same dry run until 12-02; after #133 it no longer re-files a rejected job
## Failed, capped or stuck
- SPORTSVŶN Data Keeper · 12-03 and 12-04 02:00 PT · dry run exit 2 (setup error), no job checked · 2 nights · ticket ac0a87d0 (filed 12-03, closed 12-04) · my read on why: the keeper checkout drifted from the pinned scripts; #147 and #148 pinned it and the setup error has not come back
- SPORTSVŶN Data Keeper · 12-05 and 12-06 02:00 PT · team-colours-recheck failed, CFBD timeout, no card filed, queue top unchecked · 2 nights · ticket bbf73d07 (status new) · my read on why: the colours script asks CFBD for a whole season in one call, the same timeout #121 fixed for the cfb season sync by paging week by week
- SPORTSVŶN Fixer · 12-04 08:50 PT · relay a7ecb228 (rung 2) stuck asking Derik to open the team-colours-recheck output on the droplet · 1 attempt · Derik answered "Stop here"; the 09:15 run dropped the task (nothing)
- Watcher tickets this week: BDL MLB endpoints 401 (32e3d098, since 11-22) got evidence appended on 4 nightly runs; lobby probe token expired (3e3d3464, filed 12-01, closed 12-04); cfp-status allow-list missing on the droplet (2ee66ee3, filed 12-06, open: the CFP checks at 09:00 and 17:00 were skipped); 3 NBA G1 tickets 12-06 (orl-cle 4d409185, was-nyk 7371a36f, sac-den 928e745d: still scheduled 11 min past kickoff)
## Decisions Derik made this week (now in agent memory)
- Renew the lobby probe token so the lobby check can run → "renew the token" (asked 4× 12-01; ticket closed 12-04)
- Move the rejected backfill job off the top of the queue → Not now (12-02)
- Fix the droplet data-keeper setup (ticket ac0a87d0) → Send to the Fixer (12-04)
- Fixer: open the team-colours-recheck output on the droplet → Stop here (12-04)
- Put cfp-status.allowlist.json back on the droplet → Not now (asked 2× 12-06)
- Database changes 154–159 → approved; 4 backfill dry runs → hand-closed (11-30)
## Recommendations
- Data Keeper was stuck 4 nights in a row (12-03 to 12-06); the live cause is the CFBD timeout in team-colours-recheck. Page that call week by week as #121 did, or move the job down the queue so the keeper checks something else meanwhile.
- The cfp-status allow-list is in the repo since #154 but not installed on sportsvyn-droplet (ticket 2ee66ee3); until it is, every CFP status window is skipped.
- BDL MLB 401 (32e3d098) has been open since 11-22 and the Watcher appends to it every night; fix the key or exclude MLB in the off-season so the nightly stays clean.
- 24 Watcher tickets sit at status new, the oldest from 10-28 (G1/G6 live tickets from October and November); a close list like nov30-watcher-tickets.md would clear the board.
- The Fixer relay ended on "Stop here" with nothing changed; the question it asked (read a file on the droplet) is within the Fixer's reach if it had read access to ~/crew/data; consider granting it.
## Spend
| Agent | Runs | Cost | Cap | Note |
|---|---|---|---|---|
| SPORTSVŶN Watcher | 67 | $1.75 | $0.75/run · $87/mo | 7 cron · 25 deploy · 33 board · 2 cfp-status; 46 done · 21 nothing |
| SPORTSVŶN Data Keeper | 7 | $0.21 | $0.30/run · $10/mo | 1 done · 2 nothing · 4 stuck |
| SPORTSVŶN Fixer | 2 | $0.00 | — | 1 stuck (asked Derik) · 1 nothing (Stop here) |
| Project | 76 | $1.96 | $97/mo | $1.58 month to date (2%) |
