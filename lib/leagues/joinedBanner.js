// lib/leagues/joinedBanner.js - "You're in <league> ✓" after an auto-join (15 Dec). PURE.
// The join route adds ?in=<leagueId> to where it lands; the join-step page shows the banner only when that id is
// the league the page is already showing (it never trusts the id alone).

export const JOINED_PARAM = 'in';

/** href + in=<leagueId>, keeping its own query. */
export function withJoinedFlag(href, leagueId) {
  const sep = String(href).includes('?') ? '&' : '?';
  return `${href}${sep}${JOINED_PARAM}=${encodeURIComponent(String(leagueId))}`;
}

/** The banner's words, or null when ?in= is not this league. */
export function joinedBannerText(raw, league) {
  const id = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!league || !Number.isInteger(id) || id <= 0 || Number(league.id) !== id) return null;
  return `You're in ${league.name} ✓`;
}

/** "Got a league code?": signed in, and a member of no player league. PURE over the count. */
export const showsGotCode = (userId, leagues) => userId != null && Number(leagues) === 0;
