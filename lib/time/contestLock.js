// lib/time/contestLock.js - THE CONTEST LOCK LINE: one spelling, the same for every reader.
//
// A lock is a contest rule, not a kickoff the reader plans around, so it does NOT follow the
// reader's zone: "Fri Dec 18 · 5:00 PM PT" on the Play chip, the /bracket/cfp header, the
// how-to page and the "finish before" nudge alike (and, since 8 Dec, every kickoff on the Bracket and Run pages) - with or without an sv_tz cookie (7 Dec 2026:
// a first visit had no cookie, the server painted the Eastern fallback, and the chip read 8 PM
// while the announcement said 5 PM PT). Every lock line goes through this file; the zone guard
// (lib/time/zoneGuard.test.mjs, kind LOCK) allows the one zone it names and no other file.

import { dateTimeLabel, dateLabel } from './display.js';

/** The zone every contest lock line is stated in. */
export const CONTEST_LOCK_TZ = 'America/Los_Angeles';

/**
 * THE CONTEST PAGES' ZONE (Derik, 8 Dec 2026): The Bracket and The Run show their game kickoffs in PT,
 * labelled, for every reader - the same zone as the lock, so a page never reads "8:00 PM ET" beside a
 * "5:00 PM PT" lock. app/bracket/cfp/gate.js and app/run/cfp/gate.js hand it to every formatter on the
 * page as `tz` (lib/time/display.js; generic labels read "PT").
 */
export const CONTEST_PAGE_TZ = CONTEST_LOCK_TZ;

/** "Fri Dec 18 · 5:00 PM PT" (PT, never PST/PDT), or '' for no time. */
export const contestLockLabel = (iso) => dateTimeLabel(iso, { tz: CONTEST_LOCK_TZ, generic: true });

/** "Fri Dec 18" - the lock's day, in the same zone as the line. */
export const contestLockDay = (iso) => dateLabel(iso, { tz: CONTEST_LOCK_TZ });
