// lib/run/contestView.js - JOIN-FIRST, THE RUN: the screens' contest words and links. PURE (server and client).
//
//   leagueParam(raw)                      ?league= -> a positive int, or null (junk, 0, an array's first junk value)
//   sixHref(base, { league, slot, path })  /run/cfp[/pick|/player/<id>]?slot=..&league=.. - the contest rides every hop
//   joinHref(base, league)                 /run/cfp/join?league=<id>   (the Join step)   ; league null -> ?to=sportsvyn
//   pickContest({ sv, leagues, mine, asked })  which contest Your six shows: { kind, leagueId } | { kind: 'join' } | null
//   contestsLine(n)                        "In 2 contests · Manage ›" (Part A's words)
//   burnLine({ league, names })            "Burned in this contest: ..." + the mock's sentence

export function leagueParam(raw) {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  if (!/^[1-9]\d{0,9}$/.test(s)) return null;
  const n = Number(s);
  return n <= 2147483647 ? n : null;
}

export function sixHref(base, { league = null, slot = null, path = '' } = {}) {
  const q = [];
  if (slot) q.push(`slot=${encodeURIComponent(slot)}`);
  if (league != null) q.push(`league=${encodeURIComponent(String(league))}`);
  return `${base}${path}${q.length ? `?${q.join('&')}` : ''}`;
}

export const joinHref = (base, league = null) => (league == null ? `${base}/join?to=sportsvyn` : `${base}/join?league=${encodeURIComponent(String(league))}`);

/**
 * WHICH CONTEST Your six shows. sv: in the Sportsvyn contest; leagues: the reader's Run board leagues; mine: Map
 * leagueId -> entry this round; asked: ?league=.
 *   asked and entered      -> that league
 *   asked, not entered     -> { kind: 'join', leagueId }   (the page sends them to the Join step)
 *   else Sportsvyn when in it, else the first entered league, else null (the contests hub)
 */
export function pickContest({ sv = false, leagues = [], mine = new Map(), asked = null } = {}) {
  if (asked != null) {
    const lg = leagues.find((l) => Number(l.id) === Number(asked));
    if (lg) return mine.has(Number(lg.id)) ? { kind: 'league', leagueId: Number(lg.id) } : { kind: 'join', leagueId: Number(lg.id) };
  }
  if (sv) return { kind: 'sportsvyn', leagueId: null };
  const first = leagues.find((l) => mine.has(Number(l.id)));
  return first ? { kind: 'league', leagueId: Number(first.id) } : null;
}

export const contestsLine = (n) => `${n ? `In ${n} contest${n === 1 ? '' : 's'}` : 'Not in a contest yet'} · Manage ›`;

export const BURN_SENTENCE = 'Each contest keeps its own burned list, so a different six here never uses up a player in your Sportsvyn contest.';
export const ONE_SIX_LINE = 'One six per contest per round. "Add my six" from the Sportsvyn contest = this switch on. Turn it off and the league six is its own, with its own burn rule.';
export const LINK_ON_LINE = 'On: changes to your Sportsvyn six show here too. Turn it off to pick a different six for this league.';
export const LINK_OFF_LINE = 'Off: this league has its own six and its own burned list. Turn it on to use your Sportsvyn six here again.';

/** "nobody yet." / "A (QF), B (SF)." */
export const burnNames = (burned = []) => (burned.length ? `${burned.map((b) => `${b.name} (${b.short})`).join(', ')}.` : 'nobody yet.');

export const NEEDS_SV = '"Add my six" plays your Sportsvyn six, so it needs the Sportsvyn contest. Say yes below, or pick a different six.';

/** THE JOIN STEP (pure): may CONTINUE go, and what does the step say? Nothing is preselected. */
export function joinState({ mode = null, sv = null, inSportsvyn = false } = {}) {
  if (!mode) return { go: false, line: null };
  if (!inSportsvyn && sv == null) return { go: false, line: null };
  if (mode === 'linked' && !inSportsvyn && sv !== true) return { go: false, line: NEEDS_SV };
  return { go: true, line: null };
}

export const NOT_IN_ROUND_LINE = 'You’re not in this round · Add your six ›';

/**
 * A LEAGUE / CREW BOARD, read by a member with no six this round (not entered, or entered with an empty six - the
 * creator too: nobody is entered automatically): ONE line at the top that taps to the join step. Other members
 * without a six are never listed. -> the href, or null (no line).
 *   on: join-first on; leagueId: the board's league (null = the Sportsvyn board); open: the round takes entries;
 *   entry: myLeagueEntries().get(leagueId) ({ filled }) or undefined.
 */
export function notInRoundHref(base, { on = false, leagueId = null, open = false, entry } = {}) {
  if (!on || leagueId == null || !open) return null;
  if (entry && Number(entry.filled) > 0) return null;
  return joinHref(base, leagueId);
}
