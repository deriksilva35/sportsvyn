# Handoff - droplet session Mon 14 Dec 2026, written ~21:20Z

## Main / live (merge commits, production READY)
- #190 house Run burn (own earlier picks), #191 Run picker tidy (team dropdown, Show used, injury dedupe),
  #193 league invite email + settings "Send me the invite email" (3/league/24h, auth_throttle) / "Copy invite text",
  #194 CFP promo email files + example images (public/email/cfp/*.png), #195 Run CFP card
  "Locks at each kickoff · first game Fri 5:00 PM PT", #196 every league entry counts in the
  Sportsvyn contest (reverses Dec 7 opt-in; join line "Counts on the Sportsvyn board too · earns coins").
- #196 PROD backfill dry run: 0 to place (0 league placements, 0 run_league_sixes) - nothing to write.
- Droplet release 97230073 (21:06Z, rollback 96effa0c). Deploy after lib/run|house|bracketGame|cron
  merges, in quiet hours.

## Held / waiting on Derik
- #114 coins (coins-drum-2, head 401bda31): CI green + preview READY -> Derik's GitHub review (migrations
  163/164) -> merge -> CrewOS cards -> COINS=on + redeploy (COINS_DRAW stays off). Launch-mode /coins/rules
  = "How coins work" (no placeholders). Special games (CFP bracket + Run CFP): participation no floor,
  tiers need 10 non-house. OPEN: should the 3-week streak need 10 players? Cosmetic: duplicated heading.
- CFP promo broadcast: tests sent (with images). Full send (359 recipients) on Derik's GO, by Wed 16 Dec
  10 AM PT: `DATABASE_URL="$PROD_DATABASE_URL" node scripts/broadcast.mjs --file docs/email/cfp-promo-2026-12.html --send`
  (coins version ONLY if COINS=on in production at send time). Derik to confirm images load (Gmail, iPhone Mail).
- Invite email: Derik taps "Send me the invite email" on his league -> report the send (Run first-game line
  not yet seen with real data).
- NFL TEST (264 RD 1, 263 RD 2): NO TEST ROUND IS WIPED until Derik says the test is done.

## QUEUE
1) RUN_CFP_LOBBY=on in Vercel production + redeploy when the Rd 1 push arrives (Derik's word).
2) After Rd 1: check house QF sixes have no repeats of their Rd 1 picks (#190).
3) After the Dec 18 lock: lib/mlb/advanceKick.test.mjs flaked on CI for #193 ("doubleheader day" ->
   'slate-not-done'), passes locally - likely a date dependency. Rerun once; escalate only on 2 fails
   on the same head. Also follow-up #3 (email audience/stats, /you, admin counts).
4) Deferred: creator auto-entry for a Run league; crew board/invite cleanup.
5) January: nfl-advance unit install before the Jan 16 Wild Card - through a CrewOS install card Derik
   approves, never by hand (no --install-units).

## CFP launch
- Bracket lock: Fri Dec 18 · 5:00 PM PT. The Run locks per player at kickoff; Rd 1 kickoffs (PT):
  Fri 5:00 PM IU@BYU, Sat 9:00 AM IOWA@TENN, 12:30 PM BOIS@TEX, 4:30 PM TTU@MIA. No club cap.

## Carried
- #162 dev/preview bind (not ours). crewos local commit 1561e065; soul_refs PR; AASA device tests.
- Worktrees safe to remove after merge: pickertidy, inviteemail, cfppromo, runlock, leaguecounts.

## Next step
Read this. Get Derik's #114 review + streak answer; send the promo on his GO; report the invite send.
