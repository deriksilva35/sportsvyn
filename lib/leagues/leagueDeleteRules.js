// lib/leagues/leagueDeleteRules.js - the pure half of DELETE LEAGUE / LEAVE LEAGUE. Client-safe: the sheet and the
// server read the same rule, so the button cannot enable on a name the server would refuse.
//
// THE NAME RULE: the owner types the league's name; it matches when the TRIMMED text equals the TRIMMED name
// EXACTLY - case-sensitive ("Sunday Crew" is not "sunday crew"). Typing it is the speed bump, not a password.
//
// WHICH LEAGUES CAN BE DELETED FROM THE APP: kind = 'games' only. A 'fantasy' league (the Fantrax keeper league,
// draft_configs.league_id SET NULL) is never deletable by a tap: no control, and the server refuses.

export const DELETABLE_KIND = 'games';

export const DELETE_REFUSALS = Object.freeze({
  not_owner: 'Only the league owner can delete it',
  name_mismatch: 'Type the league name exactly to delete it',
  fantasy: 'A fantasy league cannot be deleted here',
  failed: 'That did not go through - try again',
});

/** PURE. Does what the owner typed equal the league's name (trimmed, case-sensitive)? */
export function nameMatches(typed, name) {
  const t = String(typed ?? '').trim();
  return t.length > 0 && t === String(name ?? '').trim();
}

/** PURE. May this reader be offered "Delete league"? Owner of a games league. */
export const canDelete = ({ isOwner, kind }) => !!isOwner && (kind ?? DELETABLE_KIND) === DELETABLE_KIND;

/** PURE. "Leave league" is a member's control; the owner deletes instead (an owner leaving would orphan the league). */
export const canLeave = ({ isOwner, isMember }) => !!isMember && !isOwner;
