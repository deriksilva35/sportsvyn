// lib/push/copy.js - what the three notifications say. PURE, so the words are
// testable - including the house hyphen rule, which applies to a lock screen
// exactly as it applies to a mail client: an em dash pasted from a draft
// renders differently everywhere and nobody proofreads a push.
//
// SHORT IS THE SPEC. A lock screen truncates a title around 30-40 characters
// and a body around 110-150 depending on device; everything here fits the
// tightest cut, so no device ever shows half a sentence.
//
// THE URL IS WHERE THE TAP LANDS, inside the app (the shell opens it as an
// in-app navigation, not Safari).

import { DAILY_V2_PATH, dailyResultsPath } from '../daily/boardShape.js';

/** eventId prefix -> the notification. Date/board suffixes carry identity. */
export const PUSH_COPY = {
  // v2 (season-roster board) copy, relay 5a/5b - WIRED (lib/daily/
  // seasonBoardTick.js calls notifyEvent directly with these prefixes).
  // url is DAILY_V2_PATH (lib/daily/boardShape.js), not a typed literal -
  // one constant for every surface that names this board (relay 5b item 7).
  'daily-live': {
    title: 'The Daily is live',
    body: 'Your board is ready. Twelve teams, eight slots, one player from each. Three minutes when you are.',
    url: DAILY_V2_PATH,
  },
  'daily-revealed': {
    title: 'The board is settled',
    body: 'Midnight. The field is in. See the best roster, the leaderboard and where you landed.',
    // YESTERDAY'S RESULTS, NEVER TODAY'S BOARD. The event id carries the
    // edition ('daily-revealed:2026-09-08'); the tap lands on that edition's
    // results route. It used to be DAILY_V2_PATH, which at 00:01 ET is the
    // NEW board's rules card - a push about a settled board that opened
    // tomorrow's clock instead.
    urlFor: (edition) => dailyResultsPath(edition),
    url: DAILY_V2_PATH,
  },
  // THE MORNING AFTER (relay mon-12): one push to each player of yesterday's
  // board, at 9:00 AM in THEIR zone (lib/daily/morningPush.js). The event id
  // is one wave - 'daily-morning:<edition>:<zone>' - and the tap lands on that
  // edition's results, where the share button sends the roster card.
  'daily-morning': {
    title: 'The Daily',
    body: "Yesterday's picks are out - see how you did.",
    urlFor: (suffix) => dailyResultsPath(String(suffix).split(':')[0]),
    url: DAILY_V2_PATH,
  },
  // v1's OWN, ORIGINAL copy, restored under its own event-id namespace
  // (relay 5b item 4) - 'daily-live'/'daily-revealed' above were RETARGETED
  // to v2 wholesale, which meant v1's still-running daily-close cron
  // (app/api/cron/daily-close/route.js, calling notifyDailyLive/
  // notifyDailyRevealed) was about to send v2's copy and url to v1 players
  // the next time it fired. notifyDailyLive/notifyDailyRevealed (below in
  // this file's sibling notify.js) now build their eventId under THIS
  // prefix instead, and are killed outright from DAILY_V2_EPOCH so the two
  // systems never both push the same morning.
  'daily-v1-live': {
    title: 'The Daily is live',
    body: 'A new board just opened - 64 performances, one hidden week. Three minutes when you are.',
    url: '/daily/board',
  },
  'daily-v1-revealed': {
    title: 'The answer is up',
    body: 'The Daily just revealed. See the week, the perfect six and where you landed.',
    url: '/daily/board',
  },
  // TWO SPORTS, ONE TEMPLATE (relay 2c item 5). {sport} arrives already
  // upper-cased ('NFL'/'CFB') from notifyPickemOpen's own call - a fixed
  // two-or-three-letter sport code reads naturally in caps the way a name
  // would not, so the substitution does the casing rather than the template.
  'pickem-open': {
    title: "Pick'em {sport} is open",
    body: "Pick'em {sport} Board {n} is open · {games} games · first lock {lock_local}",
    // Retargeted from /games when /pickem shipped (relay 2): the tap lands
    // on the board itself, not a lobby with one more tap in it.
    url: '/pickem',
  },
  'pickem-reminder': {
    title: 'Picks lock at kickoff',
    body: 'First game is close - every pick seals when its game kicks. Call the rest now.',
    url: '/pickem',
  },
  'pickem-settled': {
    title: "Your Pick'em result is in",
    body: 'The board settled. See your record and where you landed.',
    url: '/pickem',
  },
  // The Weekly / The Draft, relay D1. UNLIKE every entry above, these carry
  // {placeholder} tokens - open is a GLOBAL fact (the contest's own lock
  // time, same for every recipient), reminder and settled are PER-RECIPIENT
  // (n_set/seat_state/pts/pct/rank differ by who is reading), so their body
  // is rendered fresh per send via renderCopy(), never sent as one shared
  // payload the way pickem's static trio is.
  'weekly-open': {
    title: 'The Weekly is open',
    body: 'The Weekly is open. Six slots, no clock. Locks {lock_local}.',
    url: '/weekly',
  },
  'weekly-reminder': {
    title: 'First kickoff in an hour',
    body: 'First kickoff in an hour. {n_set} of 6 set - each slot locks at its player\'s kickoff.',
    url: '/weekly',
  },
  'weekly-lastkick': {
    title: 'Last games kick in an hour',
    body: 'Last games kick in an hour. {n_set} of 6 set - the week closes at kickoff.',
    url: '/weekly',
  },
  // THE DRUM (coins-2 B5): two waves per drawing, keyed by the week id - the
  // winners first, then everyone else who had a coin in.
  'coins-won': {
    title: 'You won in The Drum',
    body: 'Week {week}: a coin of yours won {prize}. Open The Drum to claim it.',
    url: '/coins',
    urlFor: (week) => `/coins/results/${week}`,
  },
  'coins-result': {
    title: 'Tuesday results are in',
    body: 'Week {week} is drawn. Not this week - your {coins} in, week {next} is open now.',
    url: '/coins',
    urlFor: (week) => `/coins/results/${week}`,
  },
  'weekly-settled': {
    title: 'Your Weekly result is in',
    body: 'Week {week} is graded. {pts} pts, {pct}% of the best six. {rank} of {field}.',
    url: '/weekly',
  },
  'draft-open': {
    title: 'The Draft is open',
    body: 'Rooms are open. Eight rounds, no bench. Lock {lock_local}.',
    url: '/draft',
  },
  'draft-reminder': {
    title: 'One hour to lock',
    body: 'One hour to lock. {seat_state}.',
    url: '/draft',
  },
  'draft-settled': {
    title: 'Your Draft result is in',
    body: 'Week {week} is graded. {room_rank} in your room, {rank} of {field}.',
    url: '/draft',
  },
  // OCTOBER. Two sentences because a DNF is not a score: "you got 0" is true
  // and useless, and the reader needs to know it was an empty slot rather
  // than a bad day, because the fix is different.
  'october-settled': {
    title: 'Your six are in',
    body: '{day} is graded. {pts} pts, {rank} of {field}. Best card {best}.',
    url: '/october',
  },
  // THE RUN. Open is one sentence for everyone; the nudge and the result are
  // per reader. A DNF gets its own template for the same reason October's
  // does - "you scored 0" is true and useless.
  'run-open': {
    title: 'The Run · {round} is open',
    body: 'Set your nine - two arms, seven bats, from the clubs still alive. Each club locks at its first pitch.',
    url: '/run',
  },
  'run-reminder': {
    title: 'One day to the first lock',
    body: '{n_set} of {of} set. Each club locks at its first pitch of the round.',
    url: '/run',
  },
  'run-settled': {
    title: 'Your {round} round is in',
    body: '{pts} pts, {rank} of {field}. Best nine {best}.',
    url: '/run/board',
  },
  'run-dnf': {
    title: 'The Run · DNF',
    body: 'No slot on your nine was filled, so {round} does not count. Best nine {best}.',
    url: '/run/board',
  },
  // A PLAYER ALREADY IN A FIVE TURNED OUT / OPTED OUT before his kickoff.
  'run-swap': {
    title: 'Swap a player on your six',
    body: '{player} is {status}. Swap him before {club} kicks off.',
    url: '/run',
  },
  'october-dnf': {
    title: 'October · DNF',
    body: 'A slot was empty at first pitch on {day}, so it does not count. Best card {best}.',
    url: '/october',
  },
  // OPERATOR, NOT READER (tue-2): the postseason advance could not give a
  // series with two known clubs a round. Sent only to the admin account
  // (services/mlb-advance/index.mjs); what to do is in CLAUDE.md.
  'ops-postseason-unplaced': {
    title: 'Postseason import',
    body: 'Postseason import: {series} unplaced. See CLAUDE.md, MLB postseason.',
    url: '/mlb/bracket',
  },
  // OPERATOR (run-nfl-1): the NFL playoff advance could not place a game with two known clubs
  // (services/nfl-advance/index.mjs). Admin account only.
  'ops-nfl-unplaced': {
    title: 'NFL playoff import',
    body: 'NFL playoff import: {series} unplaced. See scripts/nfl-postseason-import.mjs.',
    url: '/run/nfl',
  },
  // OPERATOR (cfb-advance, run-cfp-1): the CFP import could not place a game with two known clubs.
  // This prefix was sent from 1 Dec with no entry here, so copyFor() returned null and it never went out.
  'ops-cfp-unplaced': {
    title: 'CFP import',
    body: 'CFP import: {series} unplaced. See scripts/cfb-postseason-import.mjs.',
    url: '/run/cfp',
  },
  // OPERATOR (6 Dec): past the listing deadline and CFBD still lists no CFP game. Once a day
  // (the id carries the ET day) until it does. Nothing is inserted automatically. Admin only.
  'ops-cfp-unlisted': {
    title: 'CFP games not in CFBD',
    body: 'CFP games still not in CFBD - run manual fallback. See CLAUDE.md, CFP: the two daily checks.',
    url: '/run/cfp',
  },
  // OPERATOR (6 Dec): cfb-advance opened a Run CFP round (Rd 1 is the one sent): list it. Admin only.
  'ops-cfp-round-open': {
    title: 'The Run · CFP',
    body: 'CFP Rd 1 open - turn on RUN_CFP_LOBBY (Vercel production, then redeploy).',
    url: '/run/cfp',
  },
  // OPERATOR (tue-6): a power-edition publish failed, so that board is still
  // on last week's edition (lib/rankings/failurePush.js). Admin account only.
  'ops-power-edition-failed': {
    title: 'Power edition',
    body: 'Publish FAILED for {list} - the board is still on last week. See sync_runs, source power-edition.',
    url: '/rankings',
  },
  // OPERATOR (thu-12): The Odds API's month crossed 50, 70 or 90% of plan
  // (lib/gridiron/oddsBudgetRun.js). {split} is each sport's share of credits
  // USED, descending, adding to 100. Admin account only.
  'ops-odds-budget': {
    title: 'Odds API',
    body: 'Odds API {pct}% of plan ({used} / {plan}) · {split}',
    url: '/admin/console',
  },
  // OPERATOR (sun-5): the cron watchdog (lib/ops/cronWatchdog.js) found a
  // critical cron with no successful run inside its interval, or contests
  // still unsettled 48h past settles_at. Admin account only, once a day each.
  'ops-cron-overdue': {
    title: 'Cron watchdog',
    body: '{job} is overdue. Last successful run {last}. The email has the detail.',
    url: '/admin/console',
  },
  'ops-contest-unsettled': {
    title: 'Cron watchdog',
    body: '{count} contest(s) unsettled 48h past settles_at: {list}.',
    url: '/admin/console',
  },
};

/**
 * The payload copy for an event id like 'daily-live:2026-08-19'.
 * @returns {object|null} null for an unknown prefix - the caller skips, not throws.
 */
export function copyFor(eventId) {
  const [prefix, ...rest] = String(eventId ?? '').split(':');
  const entry = PUSH_COPY[prefix];
  if (!entry) return null;
  // An entry with urlFor derives its url from the event id's suffix (the
  // edition date); the static url stays as the fallback for a bare prefix.
  // IDENTITY FOR EVERY ENTRY WITHOUT urlFor - callers and tests compare the
  // returned template to PUSH_COPY[prefix] itself. Only a keyed entry with a
  // suffix yields a derived copy, and that copy drops urlFor.
  const suffix = rest.join(':');
  if (!entry.urlFor || !suffix) return entry;
  const { urlFor, ...copy } = entry;
  return { ...copy, url: urlFor(suffix) };
}

/**
 * copyFor() PLUS {placeholder} substitution - for the entries above that
 * carry tokens.
 *
 * NO BRACE EVER LEAVES THIS FUNCTION (ruling). A missing param used to be
 * left as the literal "{key}" text - visible, but still a SEND: a real
 * push notification reading "...{room_rank} in your room..." on someone's
 * lock screen. Now a leftover brace after substitution THROWS instead, so
 * the caller must skip that send rather than deliver broken text -
 * RenderCopyError carries eventId and the missing key names so the catch
 * site can name exactly what happened in an alert.
 * @returns {object|null} {title, body, url} with every {key} replaced, or
 *   null for an unknown prefix (same refusal as copyFor).
 * @throws {RenderCopyError} if any {key} remains unfilled after substitution.
 */
export class RenderCopyError extends Error {
  constructor(eventId, missing) {
    super(`renderCopy(${eventId}): missing param(s) for ${missing.join(', ')}`);
    this.name = 'RenderCopyError';
    this.eventId = eventId;
    this.missing = missing;
  }
}

export function renderCopy(eventId, params = {}) {
  const copy = copyFor(eventId);
  if (!copy) return null;
  const fill = (s) => s.replace(/\{(\w+)\}/g, (m, key) => (params[key] != null ? String(params[key]) : m));
  const title = fill(copy.title);
  const body = fill(copy.body);
  const missing = [...new Set([...title.matchAll(/\{(\w+)\}/g), ...body.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))];
  if (missing.length) throw new RenderCopyError(eventId, missing);
  return { ...copy, title, body };
}
