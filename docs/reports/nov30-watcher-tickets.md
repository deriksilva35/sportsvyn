# Watcher tickets, status "new" (read 30 Nov 2026)

Source: the ids named in WEEK-45 to WEEK-48. crew_tickets lives on the CrewOS droplet; this
droplet has no CREW_DB_URL, so the list cannot be read or closed from here. The reports name
21 ids, matching Week 48's count. "Still happening" was
evaluated on PROD at about 18:00Z on 30 Nov: the G1, G6 and G4 queries return no rows.

| id | rule | what | first seen | still happening |
|---|---|---|---|---|
| a637378d | G1 | match still 'scheduled' past kickoff | 10-28..11-08 | n |
| 0cc9b2f0 | G1 | match still 'scheduled' past kickoff | 10-28..11-08 | n |
| 9ca94186 | G1 | match still 'scheduled' past kickoff | 10-28..11-08 | n |
| 86ac6b2b | G6 | EPL match "frozen" | 10-28..11-08 | n (rule bug, below) |
| c6b8f12f | G6 | EPL match "frozen" | 10-28..11-08 | n (rule bug) |
| 83d3faf1 | G6 | EPL match "frozen" | 10-28..11-08 | n (rule bug) |
| bfcbd0fb | G6 | EPL match "frozen" | 10-28..11-08 | n (rule bug) |
| b63d5787 | G6 | EPL match "frozen" | 10-28..11-08 | n (rule bug) |
| c6aeb59c | G6 | 4 EPL matches "frozen" | 11-08 | n (rule bug) |
| f4bfcc37 | G4 | contest 143/145 unsettled | 11-02 | n (both settled 11-02 16:3x) |
| 61c58f8f | G4 | contest 143/145 unsettled | 11-02 | n (settled) |
| 038aaded | G4 | contest 118 unsettled | 11-03 | n (settled 11-04 00:40) |
| f8b2b862 | SETUP | latest-deploy exits 2 | 11-05 | unknown (deploy runs succeed) |
| 893ce878 | G6 | EPL 24708 frozen 91 min | 11-21 | n (rule bug) |
| 681b0ba3 | G6 | 5 EPL matches frozen 61 min at half-time | 11-21 | n (rule bug) |
| 32e3d098 | provider-health | BDL 401 on mlb/v1/plays + lineups | 11-22 | y (key/plan, below) |
| 326c4242 | G6 | EPL 40346 frozen 31 min | 11-22 | n (rule bug) |
| d14167a6 | G6 | EPL 40347 frozen 121 min | 11-23 | n (rule bug) |
| b8528650 | G4 | contest 170 unsettled 9 h after last final | 11-24 | n (settled 11-25 00:40) |
| ec6da55f | G6 | EPL 40353-40356 frozen 26 min | 11-29 | n (rule bug) |
| f78d41c8 | G6 | EPL 40357 frozen 31 min | 11-29 | n (rule bug) |

## G6 on EPL is our bug, not the provider

crew_stats.live_matches_v reads `metadata->>'live_changed_at'`. That key is stamped only by
lib/live/write.js (the droplet poller: NBA 215/215, NFL 70/70, CFB 284/302 finals in the
last 30 days). EPL and UCL are written by the Vercel cron epl-live (lib/soccer/eplLive),
which never stamps it: 0/33 EPL and 0/36 UCL finals carry the key. EPL also has no
`live_state`, so the half-time exemption cannot apply. Every live EPL match therefore reads
as frozen 20 minutes after kickoff. During the windows the cron was running: 23 Nov 20-23Z
had 139 runs (max gap 15 min) and 0 errors; 29 Nov 14-19Z had 282 runs and 1 API-Sports
error. Fix: stamp live_changed_at in eplLive on a score/event change, or keep G6 off
EPL/UCL.

## G4 board-unsettled: the rule is earlier than the settle schedule

epl_weekly_5 settles_at = the day after the last kickoff at 22:00Z, and the settle cron
lands at 00:40Z. Contest 170 (last kickoff 11-23 20:00Z) settled on 11-25 00:40Z, on
schedule. No cron run was missed, so nothing was settled by hand. G4 should key off
settles_at, not "last final + N h".

## 32e3d098: MLB plays/lineups are off the BDL plan for the off-season

Probed 30 Nov with the product key: mlb/v1/games 200, but mlb/v1/plays and mlb/v1/lineups
are 401 for both the placeholder id and a real 2026 postseason game (15457180); nfl/v1/plays
is 200. Derik confirmed the BDL plan (30 Nov). Ruling: the probe asks those two endpoints
only when an MLB game is within 14 days, and provider-health checks them once on
1 Mar 2027 and tickets on a 401.

## Ready to close, grouped by reason

| reason | ids | close when |
|---|---|---|
| G6 false positive: EPL path never stamped live_changed_at (fixed in eplLive) | 86ac6b2b c6b8f12f 83d3faf1 bfcbd0fb b63d5787 c6aeb59c 893ce878 681b0ba3 326c4242 d14167a6 ec6da55f f78d41c8 | the watcher-fixes PR merges |
| G4 false positive: fired before settles_at; every board settled on schedule | f4bfcc37 61c58f8f 038aaded b8528650 | the G4 grace migration is applied |
| G1 resolved: the matches left 'scheduled'; the query returns no rows | a637378d 0cc9b2f0 9ca94186 | now |
| BDL plan: MLB plays/lineups gated to "MLB game within 14 days" + 1 Mar 2027 check | 32e3d098 | the watcher-fixes PR merges |

Not ready: f8b2b862 (SETUP, latest-deploy exits 2). Deploy runs succeed, but the exit-2
cause has not been read on the CrewOS side; it stays open.
