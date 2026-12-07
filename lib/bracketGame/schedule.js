// lib/bracketGame/schedule.js - the pick cards' grey strip: bowl + date. PURE.
//
// THE ANNOUNCED SCHEDULE, until the games are matches rows. CFBD lists a CFP game late (none as of 7 Dec
// 2026), and a quarterfinal row cannot even be placed in its slot until round one decides its second team.
// So the strip reads the staged match when there is one, then the committee's announced schedule
// (docs/reports/2026-12-06-cfp-launch.md, kickoffs PT), then "TBD". The date is printed in the READER'S
// zone through lib/time/display.js (lib/time/zoneGuard.test.mjs: no displayed time in a fixed zone); every
// announced 2026 kickoff is 5:00 PM PT or earlier, so its date is the same in every US zone. The semifinal pairings for the Orange
// and Sugar were not announced, so those slots stay TBD until their matches exist.
//
//   ANNOUNCED[season][slotId] = { bowl: string|null, at: ISO UTC }

import { dateLabel } from '../time/display.js';

export const ANNOUNCED = Object.freeze({
  2026: Object.freeze({
    'R1-8v9': { bowl: null, at: '2026-12-19T01:00:00Z' },        // Fri Dec 18 5:00 PM PT, Provo
    'R1-6v11': { bowl: null, at: '2026-12-19T17:00:00Z' },       // Sat Dec 19 9:00 AM PT, Knoxville
    'R1-5v12': { bowl: null, at: '2026-12-19T20:30:00Z' },       // Sat Dec 19 12:30 PM PT, Austin
    'R1-7v10': { bowl: null, at: '2026-12-20T00:30:00Z' },       // Sat Dec 19 4:30 PM PT, Miami Gardens
    'QF-2': { bowl: 'Fiesta Bowl', at: '2026-12-31T00:30:00Z' },  // Wed Dec 30 4:30 PM PT
    'QF-3': { bowl: 'Cotton Bowl', at: '2027-01-01T17:00:00Z' },  // Fri Jan 1 9:00 AM PT
    'QF-1': { bowl: 'Peach Bowl', at: '2027-01-01T21:00:00Z' },   // Fri Jan 1 1:00 PM PT
    'QF-4': { bowl: 'Rose Bowl', at: '2027-01-02T01:00:00Z' },    // Fri Jan 1 5:00 PM PT
    F: { bowl: 'National Championship', at: '2027-01-26T00:30:00Z' }, // Mon Jan 25 4:30 PM PT, Las Vegas
  }),
});

/** "Dec 31" - the calendar date in the reader's zone (lib/time/display.js), or null. */
export function gameDate(iso, tz = null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return dateLabel(iso, { tz, weekday: false }) || null;
}

/**
 * The strip for one slot after the first round: "Peach Bowl · Jan 1"; either half "TBD" when unknown.
 * match: { bowl, kickoffAt, tbd } from the staged row (or null); the announced entry fills what it lacks.
 * tz: the reader's zone (null = display.js's labelled fallback).
 */
export function stripOf(season, slotId, match = null, tz = null) {
  const a = ANNOUNCED[Number(season)]?.[slotId] ?? null;
  const bowl = match?.bowl ?? a?.bowl ?? null;
  const at = (match?.kickoffAt && !match?.tbd) ? match.kickoffAt : a?.at ?? null;
  return `${bowl ?? 'TBD'} · ${gameDate(at, tz) ?? 'TBD'}`;
}

/** The announced kickoff for a slot (ISO), or null - the first round's right-hand time when no match exists. */
export const announcedAt = (season, slotId) => ANNOUNCED[Number(season)]?.[slotId]?.at ?? null;
