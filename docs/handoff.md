# Handoff - droplet session Sat 26 Dec 2026, written ~20:45Z

## Live (merge commits, production READY)
- #217 Run preview sets (30c49d7b): meta.preview_set = a named TEST run with its own burn, board, house
  picks, carry-forward, round strip. 263/264 unchanged ('' set). Droplet release 30c49d7b (rollback f10a15e5).
- NFL rehearsal on PROD (set 'nfl-wk'): 360 TEST WK 17 (10 games Sun Dec 27 + MNF, locks 18:00Z Dec 27),
  361 TEST WK 18 (14 games Sat Jan 2 + Sun Jan 3 ET; Thu Dec 31 and MNF Jan 4 left out). House filed both.
  League 22 "NFL Test" (run/nfl, owner sportsvyn_og): sportsvyn.com/j/YMYM66KF9K3K, code 7RB64U.
  Details: docs/reports/2026-12-26-nfl-rehearsal.md (untracked on the droplet).
- Settle needs no nfl-advance: /api/cron/run-settle (hourly 06-20Z) settles a preview when all games are final.

## Held / waiting on Derik
- #216 Submit six (head 71667447, main merged in): green + preview READY. Merge on Derik's OK, before
  Sun 27 Dec 9 AM PT. Board / Play card "Submitted" is a follow-up.
- WK 18 scope: confirm leaving out Thu Dec 31 CIN-BAL and MNF Jan 4. PROD's week numbers are 16/17
  for these dates (week 18 = Jan 9-10).
- NFL TEST 263/264: NO TEST ROUND IS WIPED until Derik says the test is done (now includes 360/361).

## Watch
- Sun 27 Dec 18:00Z: first WK 17 kickoff - picks lock per club; /run/nfl/live and board show points.
- Tue 29 Dec from 06:00Z: 360 settles after MNF; then /run/nfl shows WK 18 (burn carries per club kickoff).
- CFB live cap is 2000/UTC day, hardcoded (lib/live/quota.js). Raising it was offered 18 Dec, no answer.

## QUEUE
1) Board / Play card "Submitted" for #216.
2) January: nfl-advance unit install before the Jan 16 Wild Card - CrewOS install card Derik approves.
3) advanceKick flake: rerun once, escalate on 2 fails on the same head.

## Next step
Read this. Get Derik's OK on #216 and merge it before Sun 9 AM PT; watch the 18:00Z WK 17 lock.
