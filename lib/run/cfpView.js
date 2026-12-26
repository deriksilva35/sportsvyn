// lib/run/cfpView.js - The Run · CFP, the screens' half. PURE: no database,
// no React. Everything a CFP screen prints that is a RULE (who may enter, which
// rows are greyed, what another reader may see of a six) is decided here, so
// the pages stay thin and every rule is testable without a connection.
//
//   runCfpOn(env)                       the RUN_CFP flag ('on' only)
//   cfpAccess({ env, userId, ... })     who may see / enter while it is off
//   roundStrip({ current, done, kickoffsByRound, tz })   RD1 / QF / SEMIS / FINAL
//   addLabel(slot)                      "+ Add a WR"
//   pickRows(pool, { ... })             the picker's rows, each with why it is greyed
//   maskSlot / liveRowsFrom(...)        the live round, NEVER an unlocked pick of another reader
//   scoringCard() / cfpRules()          the How-it-works card, generated from the tables
//
// THE ENGINE IS lib/run/* (sports.js registry, rules.js refuseReason, status.js
// canAdd); this file reads it and never re-states a number it holds.

import { runSport } from './sports.js';
import { practiceShort } from './practice.js';
import { refuseReason, clubStarted } from './rules.js';
import { scoreRoster } from './settle.js';
import { canAdd, REFUSAL_LINE, STATUS_LABEL, isBlocking, cleanNote } from './status.js';
import { FOOTBALL_FORMAT, FLEX_POSITIONS } from './football.js';
import { SCORING, RECEPTION_PTS } from '../fantasy/scoring.js';
import { isAdminUser } from '../admin/gate.js';
import { FALLBACK_TZ, dateLabel } from '../time/display.js';
import { availabilityLine } from './footballAvailability.js';
import { isPlaceholderKickoff } from '../mlb/kickoffTbd.js';
import { competitionRank } from '../games/rank.js';

export const CFP_SPORT = 'cfb';
const SPEC = runSport(CFP_SPORT);
// THE SAME SCREENS SERVE THE NFL PLAYOFFS (run-nfl-1): every function below that
// reads the sport takes an optional `sport`, defaulting to the CFP, so the CFP's
// callers and tests read exactly what they always read.
const specOf = (sport = CFP_SPORT) => runSport(sport);

// ---------------------------------------------------------------------------
// THE FLAG. Fail closed: only the exact word 'on' opens the public door.
// ---------------------------------------------------------------------------

import { runCfpOn } from './cfpFlag.js';
import { footballFlagOn } from './footballScreens.js';
export { runCfpOn };

/**
 * WHO IS LET IN.
 *
 *   RUN_CFP=on       everyone may look; anyone signed in may enter.
 *   otherwise        CLOSED, except:
 *                      - the admin account (lib/admin/gate.js), any round;
 *                      - a house persona, on a PREVIEW round (meta.preview).
 *
 * THE NFL'S DOOR IS THE SAME DOOR on its own flag (RUN_NFL): the sport is the
 * contest's, else `sport`, else the CFP.
 *
 * @returns {{ view: boolean, enter: boolean, mode: 'public'|'admin'|'preview'|'closed' }}
 */
export function cfpAccess({ env = process.env, userId = null, isHouse = false, contest = null, sport = null } = {}) {
  const signedIn = userId != null && String(userId).trim() !== '';
  if (footballFlagOn(sport ?? contest?.sport ?? CFP_SPORT, env)) return { view: true, enter: signedIn, mode: 'public' };
  if (signedIn && isAdminUser(userId)) return { view: true, enter: true, mode: 'admin' };
  if (signedIn && isHouse === true && contest?.meta?.preview === true) return { view: true, enter: true, mode: 'preview' };
  return { view: false, enter: false, mode: 'closed' };
}

// ---------------------------------------------------------------------------
// THE ROUND STRIP
// ---------------------------------------------------------------------------

/**
 * The strip's own words, per round. `fallback` is the published CFP calendar,
 * printed only while a round has no games on the table yet.
 */
export const CFP_ROUND_UI = Object.freeze({
  first_round: Object.freeze({ short: 'RD1', fallback: 'Dec 18-19' }),
  quarterfinal: Object.freeze({ short: 'QF', fallback: 'Dec 30 + Jan 1' }),
  semifinal: Object.freeze({ short: 'SEMIS', fallback: 'Jan 14-15' }),
  final: Object.freeze({ short: 'FINAL', fallback: 'Jan 25' }),
});
/** The NFL strip's words. Its shorts are the registry's (WC / DIV / CONF / SB LXI). */
export const NFL_ROUND_UI = Object.freeze({
  wild_card: Object.freeze({ short: 'WC', fallback: 'Jan 16-18' }),
  divisional: Object.freeze({ short: 'DIV', fallback: 'Jan 23-24' }),
  conference: Object.freeze({ short: 'CONF', fallback: 'Jan 31' }),
  super_bowl: Object.freeze({ short: 'SB LXI', fallback: 'Feb 14' }),
});
const roundUi = (sport = CFP_SPORT) => (sport === 'nfl' ? NFL_ROUND_UI : CFP_ROUND_UI);
export const cfpShort = (round, sport = CFP_SPORT) => roundUi(sport)[round]?.short ?? specOf(sport).roundShort[round] ?? String(round ?? '');

// The strip's day is the Eastern day the schedule is published in.
const DAY_TZ = FALLBACK_TZ;
const dayParts = (iso, tz = DAY_TZ) => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'short', day: 'numeric' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return { key, month: p.month, day: Number(p.day) };
};

/**
 * PURE. Kickoffs -> "Dec 18-19" / "Jan 25" / "Dec 30 + Jan 1". The ET day of
 * each game; consecutive days in one month are one run ("18-19"), runs are
 * joined with " + ". null when there is nothing to read.
 */
export function datesLabel(kickoffs = [], { tz = DAY_TZ } = {}) {
  const days = [...new Map((kickoffs ?? []).map((k) => dayParts(k, tz)).filter(Boolean).map((d) => [d.key, d])).values()]
    .sort((a, b) => a.key.localeCompare(b.key));
  if (!days.length) return null;
  const runs = [];
  for (const d of days) {
    const last = runs[runs.length - 1];
    const prev = last?.[last.length - 1];
    const next = prev && new Date(`${prev.key}T12:00:00Z`).getTime() + 86_400_000 === new Date(`${d.key}T12:00:00Z`).getTime();
    if (prev && next && prev.month === d.month) last.push(d); else runs.push([d]);
  }
  return runs.map((r) => (r.length === 1 ? `${r[0].month} ${r[0].day}` : `${r[0].month} ${r[0].day}-${r[r.length - 1].day}`)).join(' + ');
}

/**
 * PURE. The four rounds, each { round, short, label, dates, state }.
 * state: 'done' (settled) / 'on' (the round being played) / 'ahead'.
 *
 * @param kickoffsByRound  { [round]: [iso] } - the round's games, when staged
 */
export function roundStrip({ current = null, done = [], kickoffsByRound = {}, tz = DAY_TZ, sport = CFP_SPORT } = {}) {
  const settled = new Set(done ?? []);
  const spec = specOf(sport);
  return spec.rounds.map((r) => ({
    round: r,
    short: cfpShort(r, sport),
    label: spec.roundLabel[r],
    dates: datesLabel(kickoffsByRound?.[r] ?? [], { tz }) ?? roundUi(sport)[r].fallback,
    state: settled.has(r) ? 'done' : r === current ? 'on' : 'ahead',
  }));
}

/** PURE. Kickoffs -> their first-to-last day span: "Dec 3-7", "Dec 31 - Jan 4", "Dec 10". */
export function spanLabel(kickoffs = [], { tz = DAY_TZ } = {}) {
  const days = (kickoffs ?? []).map((k) => dayParts(k, tz)).filter(Boolean).sort((a, b) => a.key.localeCompare(b.key));
  if (!days.length) return null;
  const a = days[0]; const b = days[days.length - 1];
  if (a.key === b.key) return `${a.month} ${a.day}`;
  return a.month === b.month ? `${a.month} ${a.day}-${b.day}` : `${a.month} ${a.day} - ${b.month} ${b.day}`;
}

/**
 * PURE. A FOOTBALL PREVIEW RUN's strip (nfl-test-2wk): two or more meta.preview rounds
 * of one sport and season are one test run, and the strip is THEIR rounds - "TEST RD 1
 * · Dec 3-7 / TEST RD 2 · Dec 10-14" - not the postseason's four, which this run never
 * plays. A lone preview round keeps the postseason strip (null here).
 *
 * @param rounds  [{ id, roundIndex, label, settled, kickoffs: [iso] }]
 * @param currentId  the round the screens are on
 */
export function previewStrip(rounds = [], { currentId = null, tz = DAY_TZ, practice = false } = {}) {
  if (!Array.isArray(rounds) || rounds.length < 2) return null;
  return [...rounds]
    .sort((a, b) => (Number(a.roundIndex) || 0) - (Number(b.roundIndex) || 0) || Number(a.id) - Number(b.id))
    .map((r, i) => ({
      round: `preview-${r.id}`,
      short: r.label ? (practice ? practiceShort(r.label).split(' \u00b7 ')[0] : String(r.label)) : `TEST RD ${i + 1}`,
      label: r.label ? String(r.label) : `TEST RD ${i + 1}`,
      dates: practice ? ['Practice', spanLabel(r.kickoffs ?? [], { tz })].filter(Boolean).join(' \u00b7 ') : spanLabel(r.kickoffs ?? [], { tz }) ?? '',
      state: r.settled ? 'done' : String(r.id) === String(currentId) ? 'on' : 'ahead',
    }));
}

// ---------------------------------------------------------------------------
// THE SIX
// ---------------------------------------------------------------------------

/**
 * The round's title on the screens: a TEST (preview) round reads its own label ("TEST RD 1"), never
 * the real round it borrows its stage from ("Wild Card"). `c` is a contests row (meta) or runView's
 * contest ({ round, label, preview }).
 */
export function roundTitle(c, sport = CFP_SPORT) {
  const meta = c?.meta ?? c ?? {};
  if (c?.practice === true) return practiceShort(meta.label);
  const preview = c?.preview === true || meta?.preview === true;
  if (preview && meta.label) return meta.preview === true && String(meta.preview_set ?? '') !== '' ? practiceShort(meta.label) : String(meta.label);
  return meta.round ? specOf(sport).roundLabel[meta.round] ?? null : null;
}

/** "+ Add a QB" / "+ Add an RB" / "+ Add a WR" / "+ Add a FLEX" - the slot's own label. */
export function addLabel(slot) {
  const label = SPEC.slotLabel[slot] ?? String(slot ?? '').toUpperCase();
  // AN RB: the article follows the sound, and R is spoken "ar".
  const an = /^[AEFHILMNORSX]/.test(label) && label.length <= 3;
  return `+ Add ${an ? 'an' : 'a'} ${label}`;
}

/** Who a slot takes, in words: "QB" / "RB, WR or TE". */
export function slotTakes(slot) {
  const kind = SPEC.kindOf(slot);
  if (kind === 'FLEX') return `${FLEX_POSITIONS.slice(0, -1).join(', ')} or ${FLEX_POSITIONS[FLEX_POSITIONS.length - 1]}`;
  return kind ?? '';
}

/**
 * A pool row's status as { status, note }. The pool (lib/run/footballPool.js)
 * carries it FLAT - status: 'q', statusNote - and an older shape nested it;
 * both read the same here.
 */
export function statusOf(p) {
  if (p == null) return null;
  if (typeof p.status === 'string') return { status: p.status, note: p.statusNote ?? null };
  return p.status ?? null;
}

/** The status badge: null for an active player. */
export function statusBadge(st) {
  const s = st?.status ?? null;
  if (!s || s === 'active') return null;
  return { status: s, label: STATUS_LABEL[s] ?? String(s).toUpperCase(), note: cleanNote(st?.note ?? null), blocking: isBlocking(s) };
}

/** Every refusal, as the sentence the card prints. */
export const CFP_REASON = Object.freeze({
  signed_out: 'Sign in to play.',
  closed: 'The Run · CFP is not open yet.',
  used: 'You already used him in an earlier round.',
  already_on_roster: 'He is already in your six.',
  club_has_bye: 'His team has a first-round bye - seeds 1-4 enter at the quarterfinal.',
  club_not_alive: 'His team is not in this round.',
  game_started: 'His team has kicked off - he is locked.',
  wrong_kind: 'That slot takes a different position.',
  bad_slot: 'Pick a slot first.',
  settled: 'This round is already graded.',
  not_open: 'This round has not opened yet.',
  no_board: 'There is no round open.',
  unreachable: 'That pick did not reach the server. Tap it again.',
  incomplete: 'Fill all six slots, then submit.',
  // JOIN-FIRST (one six per contest per round)
  not_entered: 'You are not in that contest yet - join it first.',
  not_in_sportsvyn: 'Enter the Sportsvyn contest first.',
  not_member: 'You are not in that league.',
  round_locked: 'Every team in this round has kicked off - join from the next round.',
  ...REFUSAL_LINE,
});

/** The NFL's refusals that differ from the CFP's words. */
const NFL_REASON = Object.freeze({
  closed: 'The Run · NFL is not open yet.',
  club_has_bye: 'His team has a first-round bye - the 1 seed in each conference enters at the Divisional round.',
});

/**
 * THE CFP NAMES THE TEAM (Derik, 9 Dec): a bye club -> "Georgia doesn't play in Round 1", an eliminated one ->
 * "Georgia is out". Only the SENTENCE: the reason codes (club_has_bye / club_not_alive) are rules.js's and
 * unchanged. `team` is the club's display name (the abbreviation when there is no name); `pickRound` the round
 * key being picked. The NFL (and a caller that passes no team) keeps the generic sentences above.
 */
export function namedClubLine(reason, { team = null, pickRound = null, sport = CFP_SPORT } = {}) {
  if (sport !== CFP_SPORT || !team) return null;
  const n = specOf(sport).rounds.indexOf(pickRound) + 1;
  if (reason === 'club_has_bye') return `${team} doesn't play in ${n > 0 ? `Round ${n}` : 'this round'}`;
  if (reason === 'club_not_alive') return `${team} is out`;
  return null;
}

export function reasonLine(r, { usedIn = null, sport = CFP_SPORT, team = null, pickRound = null } = {}) {
  const reason = typeof r === 'string' ? r : r?.reason;
  const named = namedClubLine(reason, { team, pickRound, sport });
  if (named) return named;
  const round = usedIn ?? (typeof r === 'object' ? r?.usedIn : null);
  if (reason === 'used' && round) return `You used him in ${cfpShort(round, sport)}.`;
  if (sport === 'nfl' && NFL_REASON[reason]) return NFL_REASON[reason];
  return CFP_REASON[reason] ?? 'That pick did not save.';
}

/** The first empty slot that takes this player, else the first slot that takes him. */
export function slotFor(player, lineup = {}, sport = CFP_SPORT) {
  const spec = specOf(sport);
  const fits = spec.slots.filter((s) => spec.eligible(s, player));
  return fits.find((s) => lineup?.[s]?.playerId == null) ?? fits[0] ?? null;
}

/**
 * PURE. The picker's rows. Every pool row, each carrying what the picker
 * prints beside it - and the refusal is refuseReason()'s, the same function
 * the server's door runs, so a greyed row and a refused save say one thing.
 *
 * @param pool     poolFor()'s { byClub: { [teamId]: [row] } }; a cfb row carries
 *                 seed / nextKickoff / status + statusNote (lib/run/footballPool.js)
 * @param opts.slot     the slot being filled (null: every row, slot per player)
 * @param opts.lineup   the reader's six, { slot: { playerId, teamId, ... } }
 * @param opts.used     { playerId: round } - the burn
 * @param opts.clubs    the round's board clubs (seed, bye, opponent)
 * @param opts.games    roundGames() rows (the club locks)
 * @param opts.kickoffLabel  (iso) -> string, the page's zone
 * @param opts.dayOf         (iso) -> 'YYYY-MM-DD' chip key
 */
export function pickRows(pool, {
  slot = null, lineup = {}, used = {}, clubs = [], games = [], now = new Date(),
  kickoffLabel = (iso) => (iso ? String(iso) : ''), dateOf = (iso) => dateLabel(iso, { tz: null, weekday: false }), dayOf = (iso) => dayParts(iso)?.key ?? null,
  sport = CFP_SPORT, off = new Map(), offName = null, teamNames = new Map(), pickRound = null,
} = {}) {
  const board = { clubs };
  const usedMap = new Map(Object.entries(used ?? {}).map(([k, v]) => [String(k), v]));
  const clubBy = new Map((clubs ?? []).map((c) => [String(c.teamId), c]));
  const spec = specOf(sport);
  const onFive = new Map(spec.slots.filter((s) => lineup?.[s]?.playerId != null)
    .map((s) => [String(lineup[s].playerId), s]));
  const firstKick = (teamId) => {
    const mine = (games ?? []).filter((g) => String(g.homeTeamId) === String(teamId) || String(g.awayTeamId) === String(teamId))
      .map((g) => g.kickoffAt).filter(Boolean).sort();
    return mine[0] ?? null;
  };
  const out = [];
  for (const [teamId, rows] of Object.entries(pool?.byClub ?? {})) {
    const club = clubBy.get(String(teamId)) ?? null;
    for (const p of rows ?? []) {
      const target = slot ?? slotFor(p, lineup, sport);
      const eligible = target != null && spec.eligible(target, p);
      const kickoff = p.nextKickoff ?? firstKick(p.teamId ?? teamId);
      // THE GAME LINE ("vs BYU · Fri Dec 4 · 5:00 PM PT"): his club's first game of the round,
      // through the same gameLine() the roster rows use. No game on the table: the pool's own
      // kickoff and opponent, home/away unknown.
      const game = clubGame(p.teamId ?? teamId, games, clubs)
        ?? (kickoff ? { kickoffAt: kickoff, tbd: false, home: null, opponent: p.opponent ?? club?.opponent ?? null } : null);
      const st = statusOf(p);
      const badge = statusBadge(st);
      const verdict = canAdd(st?.status ?? null, st?.note ?? null);
      const mine = onFive.has(String(p.playerId));
      // NOT IN THIS ROUND (bye / out): his club is a field club the round does not play. Display only - the
      // refusal above (refuseReason, the server's own) is untouched.
      const offState = off.get(String(p.teamId ?? teamId)) ?? (club?.bye === true ? 'bye' : null);
      const usedIn = usedMap.get(String(p.playerId)) ?? null;
      const started = clubStarted(p.teamId ?? teamId, now, { games });
      let reason = target == null ? 'wrong_kind'
        : refuseReason(lineup, target, { ...p, teamId: p.teamId ?? Number(teamId) }, { board, used: usedMap, now, games, sport });
      // On your six is its own tag, not a refusal (the slot holding him is his).
      if (reason === 'already_on_roster' || (mine && reason == null)) reason = null;
      if (!reason && !verdict.ok) reason = verdict.reason;
      out.push({
        playerId: String(p.playerId),
        name: p.name ?? p.short ?? 'Player',
        short: p.short ?? p.name ?? 'Player',
        position: p.position ?? p.kind ?? null,
        kind: p.kind ?? p.position ?? null,
        teamId: p.teamId ?? Number(teamId),
        team: p.team ?? club?.abbr ?? null,
        seed: p.seed ?? club?.seed ?? null,
        bye: offState === 'bye',
        off: offState,
        opponent: club?.opponent ?? null,
        kickoffAt: kickoff,
        kickoff: kickoff ? kickoffLabel(kickoff) : null,
        gameLine: game ? gameLine(game) : null,
        day: kickoff ? dayOf(kickoff) : null,
        ppg: p.ppg ?? null,
        badge,
        // THE STATUS NOTE for any status (an Active player can carry "Cleared to return Sat"), and the
        // amber missed-games line - a heads-up that never blocks an ADD.
        note: cleanNote(st?.note ?? null),
        availLine: availabilityLine(p.availability ?? null, dateOf),
        warning: verdict.ok ? verdict.warning : null,
        slot: target,
        eligible,
        mine,
        mineSlot: mine ? onFive.get(String(p.playerId)) : null,
        usedIn,
        started,
        // PLAYING: on a team in this round that has not kicked off, and not
        // OUT / OPTED OUT. "Playing only" (the default) shows these.
        playing: !offState && !started && !(badge?.blocking),
        reason: mine ? null : reason,
        reasonLine: mine ? null : reason ? reasonLine(reason, { usedIn, sport, pickRound, team: teamNames.get(String(p.teamId ?? teamId)) ?? club?.name ?? p.team ?? club?.abbr ?? null }) : null,
        canAdd: !mine && reason == null && eligible,
        tag: mine ? 'In your six' : usedIn ? `Used in ${cfpShort(usedIn, sport)}`
          : offState === 'bye' ? `Bye in ${offName ?? 'this round'}` : offState === 'out' ? 'Out' : null,
      });
    }
  }
  // OFF-ROUND PLAYERS LAST (bye / out), then the picker's order.
  return out.sort((a, b) => (Number(a.off != null) - Number(b.off != null)) || (Number(b.ppg ?? -1) - Number(a.ppg ?? -1)) || String(a.short).localeCompare(String(b.short)));
}

// ---------------------------------------------------------------------------
// THE LIVE ROUND - privacy before the lock
// ---------------------------------------------------------------------------

/**
 * PURE. One slot as another reader may see it.
 *
 * NEVER AN UNLOCKED PICK. A slot of someone else's six reads "Locked in"
 * until that player's team kicks off - the name, the team, the player id and
 * the line are not in the returned object at all, so nothing downstream (a
 * page, a serialised prop, a test) can print what it was never given.
 * The reader's own six is always shown.
 */
export function maskSlot(slot, { own = false, started = false, final = false } = {}) {
  const base = { slot: slot.slot, label: SPEC.slotLabel[slot.slot] ?? slot.slot };
  if (slot.state === 'empty' || slot.playerId == null) return { ...base, state: 'empty', hidden: false };
  if (!own && !started) return { ...base, state: 'locked_in', hidden: true };
  return {
    ...base,
    hidden: false,
    state: slot.state,
    playerId: String(slot.playerId),
    name: slot.name ?? null,
    team: slot.team ?? slot.abbr ?? null,
    points: slot.points,
    line: slot.line ?? null,
    started,
    // LIVE UNTIL THE STATS ARE FINAL: the box-score source of record has not
    // landed for this slot yet, so its number can still move. The CFP waits on
    // CFBD's rows; the NFL has one table, so its slot is live until his club's
    // game is over.
    live: started && (slot.source === 'nfl' ? final !== true : slot.source !== 'cfbd'),
  };
}

const clubPlaying = (teamId, games, now) => {
  const mine = (games ?? []).filter((g) => String(g.homeTeamId) === String(teamId) || String(g.awayTeamId) === String(teamId));
  if (mine.some((g) => g.status === 'live')) return 'playing';
  if (mine.length && mine.every((g) => g.status === 'final')) return 'done';
  return clubStarted(teamId, now, { games }) ? 'playing' : 'ahead';
};

/**
 * PURE. The live round's ranked list.
 *
 * @param entries  [{ userId, handle, house, lineup, submittedAt }]
 * @param rows     readRoundLines('cfb', matchIds)
 * @param games    roundGames() rows
 * @param clubs    clubStateFrom() (alive / gamesPlayed)
 * @param viewerId the reader - their own six is never masked
 * @returns [{ userId, handle, house, you, rank, points, playing, toGo, slots }]
 */
export function liveRowsFrom({ entries = [], rows = [], games = [], clubs = [], viewerId = null, now = new Date(), sport = CFP_SPORT } = {}) {
  const scored = entries.map((e) => {
    const own = viewerId != null && String(e.userId) === String(viewerId);
    const card = scoreRoster(e.lineup ?? {}, rows, clubs, { sport });
    let playing = 0; let toGo = 0;
    const slots = card.slots.map((s) => {
      const pick = e.lineup?.[s.slot] ?? null;
      const phase = pick?.teamId != null ? clubPlaying(pick.teamId, games, now) : null;
      if (phase === 'playing') playing += 1;
      if (phase === 'ahead') toGo += 1;
      return maskSlot({ ...s, name: pick?.name ?? null, team: pick?.team ?? null }, { own, started: phase != null && phase !== 'ahead', final: phase === 'done' });
    });
    return {
      userId: e.userId, handle: e.handle ?? 'player', house: e.house === true, you: own,
      points: card.total, playing, toGo, filled: card.filled, slots, submittedAt: e.submittedAt ?? null,
    };
  });
  return competitionRank(scored, (r) => r.points, (r) => r.submittedAt);
}

// ---------------------------------------------------------------------------
// HOW IT WORKS - generated from the tables
// ---------------------------------------------------------------------------

const fmt = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const signed = (v) => (v > 0 ? `+${fmt(v)}` : fmt(v));

/**
 * The scoring card, ROW BY ROW FROM lib/fantasy/scoring.js. Nothing here is a
 * typed number: retune the Weekly's table and this card says the new thing.
 */
export function scoringCard(format = FOOTBALL_FORMAT) {
  return [
    { key: 'passYds', label: 'Passing yards', value: `1 per ${fmt(SCORING.passYdsPerPt)}` },
    { key: 'passTd', label: 'Passing TD', value: signed(SCORING.passTd) },
    { key: 'int', label: 'Interception', value: signed(SCORING.interception) },
    { key: 'rushYds', label: 'Rushing yards', value: `1 per ${fmt(SCORING.rushYdsPerPt)}` },
    { key: 'rushTd', label: 'Rushing TD', value: signed(SCORING.rushTd) },
    { key: 'recYds', label: 'Receiving yards', value: `1 per ${fmt(SCORING.recYdsPerPt)}` },
    { key: 'recTd', label: 'Receiving TD', value: signed(SCORING.recTd) },
    { key: 'rec', label: 'Reception', value: signed(RECEPTION_PTS[format]) },
    { key: 'fumbleLost', label: 'Fumble lost', value: signed(SCORING.fumbleLost) },
  ];
}

/** The rules, worded off the registry (slots, byes, burn). */
export function cfpRules(sport = CFP_SPORT) {
  const spec = specOf(sport);
  const slots = spec.slots.map((s) => spec.slotLabel[s]).join(', ');
  const byes = spec.byeSeeds[spec.rounds[0]] ?? [];
  // The NFL's bye is one seed in each conference; the CFP's is a run of seeds.
  const byeLine = byes.length > 1
    ? `Seeds ${byes[0]}-${byes[byes.length - 1]} have a first-round bye.`
    : `The ${byes[0]} seed in each conference has a first-round bye.`;
  return [
    `Pick ${spec.rosterSize} a round: ${slots}. each FLEX takes ${slotTakes('flex')}.`,
    `Only players on teams still alive in that round. ${byeLine}`,
    'Each player locks when his team kicks off. Until then you can swap him.',
    `Once his team kicks off, a player you used is burned for the rest of the ${sport === 'nfl' ? 'postseason' : 'playoff'}.`,
    'Weekly PPR scoring. An empty slot scores 0. Your one six counts on every board you are on.',
    'Private leagues are members only. House entries play only on the Sportsvyn board, are marked, and never count for prizes.',
  ];
}

// ---------------------------------------------------------------------------
// THE SIX AS ITS SCREEN DRAWS IT
// ---------------------------------------------------------------------------

/** Map(playerId -> pool row) across every club. */
export function poolIndex(pool) {
  const out = new Map();
  for (const rows of Object.values(pool?.byClub ?? {})) for (const r of rows ?? []) out.set(String(r.playerId), r);
  return out;
}

/** The reader's lineup back out of runView's slots: { slot: { playerId, teamId, ... } }. */
export function lineupOfView(view) {
  const out = {};
  for (const s of view?.slots ?? []) {
    if (s.playerId == null) continue;
    out[s.slot] = { playerId: String(s.playerId), teamId: s.teamId, name: s.name ?? null, team: s.team ?? null };
  }
  return out;
}

/**
 * PURE. A roster row's game line: "Sat Dec 19 · 12:30 PM PT · vs OPP". The day and
 * the clock are read in ONE zone (Pacific by default, labelled "PT"), so a 7:30 PM
 * PT kickoff that is the next day in UTC still names its Pacific day. "vs" when the
 * player's club is home, "@" when away. An unset kickoff (the stored kickoff_tbd
 * flag, or the midnight-ET placeholder) reads "Sat Dec 19 · TBD · vs OPP". Nothing
 * here knows the sport: NFL and CFB rows go through the same function.
 *
 * @param g.kickoffAt  ISO instant
 * @param g.tbd        the stored kickoff_tbd flag
 * @param g.home       true home, false away, null unknown (no "vs"/"@")
 * @param g.opponent   opponent abbreviation
 * @returns string | null (null with no kickoff)
 */
export function gameLine({ kickoffAt = null, tbd = false, home = null, opponent = null } = {},
  { tz = 'America/Los_Angeles', tzLabel = 'PT' } = {}) {
  const d = kickoffAt ? new Date(kickoffAt) : null;
  if (!d || !Number.isFinite(d.getTime())) return null;
  const isTbd = tbd === true || isPlaceholderKickoff(kickoffAt);
  // A placeholder is midnight ET; its day is the ET day the provider meant, not the Pacific evening before.
  const dayZone = isTbd ? 'America/New_York' : tz;
  const day = new Intl.DateTimeFormat('en-US', { timeZone: dayZone, weekday: 'short', month: 'short', day: 'numeric' })
    .format(d).replace(',', '');
  const clock = isTbd ? 'TBD' : `${new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(d)} ${tzLabel}`;
  const vs = opponent ? `${home === true ? 'vs ' : home === false ? '@ ' : ''}${opponent}` : null;
  return [day, clock, vs].filter(Boolean).join(' \u00b7 ');
}

/**
 * PURE. A club's first game of the round off roundGames() rows, as gameLine() takes it:
 * { kickoffAt, tbd, home, opponent } (opponent off the board's club row). null with no game.
 */
export function clubGame(teamId, games = [], clubs = []) {
  const id = String(teamId ?? '');
  const g = (games ?? []).filter((x) => String(x.homeTeamId) === id || String(x.awayTeamId) === id)
    .filter((x) => x.kickoffAt).sort((a, b) => new Date(a.kickoffAt) - new Date(b.kickoffAt))[0];
  if (!g) return null;
  const club = (clubs ?? []).find((c) => String(c.teamId) === id);
  return { kickoffAt: g.kickoffAt, tbd: g.kickoffTbd === true, home: String(g.homeTeamId) === id, opponent: club?.opponent ?? null };
}

/**
 * PURE. runView's slots -> the six rows screen 1 draws: label, the empty
 * slot's "+ Add a WR", and a filled slot's status badge / Q warning off the
 * pool row (the pool carries status; the lineup does not).
 */
export function fiveSlots(view, pool = null, sport = view?.contest?.sport ?? CFP_SPORT) {
  const idx = poolIndex(pool ?? view?.pool);
  return specOf(sport).slots.map((slot) => {
    const s = (view?.slots ?? []).find((x) => x.slot === slot) ?? { slot };
    const row = s.playerId != null ? idx.get(String(s.playerId)) ?? null : null;
    const st = statusOf(row);
    const verdict = canAdd(st?.status ?? null, st?.note ?? null);
    return {
      slot,
      label: SPEC.slotLabel[slot],
      add: addLabel(slot),
      playerId: s.playerId != null ? String(s.playerId) : null,
      name: s.name ?? row?.short ?? row?.name ?? null,
      team: s.team ?? row?.team ?? null,
      position: row?.position ?? null,
      badge: statusBadge(st),
      // OUT / OPTED OUT after he was picked: the swap prompt, while he can move.
      warning: s.playerId == null ? null
        : !verdict.ok ? (s.locked ? null : 'Not playing - swap him before his team kicks off.') : verdict.warning,
      locked: s.locked === true,
      points: s.points ?? null,
      gameLine: s.playerId == null || !s.game ? null : gameLine(s.game),
    };
  });
}
