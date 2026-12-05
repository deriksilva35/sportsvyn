// lib/leagues/leagueType.js - LEAGUE vs CREW: the words, the names of games, the lock label. PURE and client-safe.
//
// The copy is the locked mocks' (docs/design/mocks/league-types-p2). The scope itself
// (which boards a league shows on) is lib/leagues/scope.js; this file is only what a
// reader is TOLD: the create sheet's two radios, the settings switch and the invite card.

import { gameLabel } from './settings.js';

export const SCOPES = Object.freeze(['league', 'crew']);

/** @returns {{ok:true, scope}|{ok:false, reason}} undefined/'' -> 'league'; anything but league|crew is refused. */
export function parseScope(raw) {
  if (raw == null || raw === '') return { ok: true, scope: 'league' };
  return SCOPES.includes(raw) ? { ok: true, scope: raw } : { ok: false, reason: 'Pick a league or a crew' };
}

const RUN = Object.freeze({
  cfb: { name: 'The Run · CFP', short: 'CFP', version: 'CFP', href: '/run/cfp' },
  nfl: { name: 'The Run · NFL', short: 'NFL', version: 'NFL playoffs', href: '/run/nfl' },
});

export const gameKey = (game, sport) => `${game}:${sport ?? 'all'}`;

/** "The Run · CFP", "The Daily", "Pick'em · NFL". */
export function gameName(game, sport = null) {
  if (game === 'run') return RUN[sport]?.name ?? 'The Run';
  if (!sport || sport === 'all') return gameLabel(game);
  return `${gameLabel(game)} · ${String(sport).toUpperCase()}`;
}

/** "CFP", "NFL" for a Run; otherwise the full name (the RUN IT BACK button's tail). */
export function gameShort(game, sport = null) {
  if (game === 'run' && RUN[sport]) return RUN[sport].short;
  return gameName(game, sport);
}

/** The short board name: "CFP", "NFL playoffs" for a Run; otherwise the name. */
export function gameVersion(game, sport = null) {
  if (game === 'run' && RUN[sport]) return RUN[sport].version;
  return gameName(game, sport);
}

/** Where a game's board lives (Run football only is certain; every other game opens the Play page). */
export function gameHref(game, sport = null) {
  if (game === 'run' && RUN[sport]) return RUN[sport].href;
  return '/games';
}

/** "Sat Jan 9 · 1:00 PM ET" - the lock, in the sports day's zone. */
export function lockLabel(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' }).format(d).replace(',', '');
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }).format(d);
  return `${day} · ${time} ET`;
}

/** The create sheet's two radios. `name` = the game(s) being started ("The Run · CFP"), `board` = "the CFP board". */
export function scopeOptions({ name, board }) {
  return [
    {
      key: 'league', title: 'Just this game',
      body: `${name} only. It shows on ${board}, and only people who join can see its scores and chat.`,
    },
    {
      key: 'crew', title: 'A crew · every game',
      body: "Your group follows you to every game: The Run, Daily, Pick'em, Weekly and Draft. Each board ranks only the members who played that game.",
    },
  ];
}
export const CREATE_FOOT = 'You get a join code and a link to send. The owner can switch between league and crew later.';

/** The settings switch: "League · The Run · NFL only" / "Crew · every game", and its helper. */
export const scopeSwitchLabels = (name) => ({ league: `League · ${name} only`, crew: 'Crew · every game' });
export const SCOPE_HELP = "Switching to a crew puts it on every game's board. Members only show in a game's standings once they've played it.";

/** The invite card's words. `p`: { ownerHandle, version, oldVersion, inCount, oldCount, lockAt }. */
export function runBackBody(p) {
  const who = p.ownerHandle ? `@${p.ownerHandle}` : 'The owner';
  const lock = lockLabel(p.lockAt);
  return `${who} started the ${p.version} version. ${p.inCount} of ${p.oldCount} from the ${p.oldVersion} league are in.${lock ? ` Picks lock ${lock}.` : ''}`;
}
