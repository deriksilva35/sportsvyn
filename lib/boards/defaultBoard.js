// lib/boards/defaultBoard.js - WHICH BOARD A CFP GAME OPENS ON (15 Dec, Derik). PURE.
//
// On /run/cfp, /run/cfp/board and /bracket/cfp/board, YOUR BOARDS opens on, in order:
//   1. a ?league= link - always wins (an id, or 'sportsvyn' for the public board);
//   2. the board the reader last chose for this game (a cookie, sv_board_<game>_<sport>), if still theirs;
//   3. their private league for this game, the most recently joined if several (crews only after leagues);
//   4. Sportsvyn, only if they have none.
// The answer is the ?league= value the pages already understood: an id string, or null for Sportsvyn.

export const SPORTSVYN_BOARD = 'sportsvyn';
export const BOARD_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;
export const boardCookieName = (game, sport = 'cfb') => `sv_board_${game}_${sport}`;

const one = (raw) => {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v == null ? '' : String(v).trim();
};
const joinedMs = (l) => {
  const t = l?.my_joined_at == null ? NaN : new Date(l.my_joined_at).getTime();
  return Number.isFinite(t) ? t : 0;
};

/**
 * @param leagues    the reader's leagues on this game's board ({ id, my_joined_at, scope/kind... })
 * @param wanted     the raw ?league= value
 * @param remembered the cookie's value
 * @param isCrew     (league) => boolean
 * @returns { param: string|null, source: 'link'|'remembered'|'league'|'sportsvyn' }
 */
export function defaultBoard(leagues = [], { wanted = null, remembered = null, isCrew = () => false } = {}) {
  const w = one(wanted);
  if (w) return { param: w === SPORTSVYN_BOARD ? null : w, source: 'link' };
  const r = one(remembered);
  if (r === SPORTSVYN_BOARD) return { param: null, source: 'remembered' };
  if (r && leagues.some((l) => String(l.id) === r)) return { param: r, source: 'remembered' };
  const newest = (xs) => [...xs].sort((a, b) => joinedMs(b) - joinedMs(a) || Number(b.id) - Number(a.id))[0] ?? null;
  const lg = newest(leagues.filter((l) => !isCrew(l))) ?? newest(leagues.filter((l) => isCrew(l)));
  return lg ? { param: String(lg.id), source: 'league' } : { param: null, source: 'sportsvyn' };
}

/** The cookie line the board writes when the reader picks a board by link. Null for a value that is no board. */
export function boardCookieLine(game, sport, raw) {
  const v = one(raw);
  if (v !== SPORTSVYN_BOARD && !/^[1-9]\d{0,9}$/.test(v)) return null;
  return `${boardCookieName(game, sport)}=${v}; Path=/; Max-Age=${BOARD_COOKIE_MAX_AGE}; SameSite=Lax`;
}
