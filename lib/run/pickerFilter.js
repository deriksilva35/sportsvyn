// lib/run/pickerFilter.js - PURE pieces of the Run player picker (components/run/cfp/CfpPicker.js).

/** Sort key: alphabetical by abbreviation, case-blind. */
const byAbbr = (a, b) => String(a.abbr ?? '').localeCompare(String(b.abbr ?? ''), 'en', { sensitivity: 'base' });

/**
 * The team dropdown: { playing: [...], groups: [{ key, label, teams }] }. Playing clubs first, alphabetical by abbr;
 * then the bye / out clubs, each group labelled and alphabetical. NFL has no off clubs, so one flat list.
 */
export function teamOptions(teams = [], { offName = null } = {}) {
  const playing = teams.filter((t) => !t.off).sort(byAbbr);
  const groups = [];
  const bye = teams.filter((t) => t.off === 'bye').sort(byAbbr);
  const out = teams.filter((t) => t.off && t.off !== 'bye').sort(byAbbr);
  if (bye.length) groups.push({ key: 'bye', label: `Bye in ${offName ?? 'this round'}`, teams: bye });
  if (out.length) groups.push({ key: 'out', label: 'Out', teams: out });
  return { playing, groups };
}

/**
 * Which rows the list shows. Order is the server's (available by rank, then bye / out last) and is NOT changed here:
 * a used player keeps his ranked place when "Show used" is on.
 * Used players (burned in an earlier round) are hidden unless showUsed; "Playing only" hides bye / out, never used.
 */
export function visibleRows(rows, { slot = null, team = 'all', day = 'all', playingOnly = true, showUsed = false } = {}) {
  return rows.filter((r) => (slot ? r.eligible : true)
    && (team === 'all' || String(r.teamId) === String(team))
    && (day === 'all' || r.day === day)
    && (!playingOnly || r.playing || r.mine)
    && (showUsed || r.usedIn == null || r.mine));
}

/** search string ("?slot=wr2&team=5") with team set (or dropped for 'all'). Everything else rides along. */
export function withTeam(search, team) {
  const p = new URLSearchParams(String(search ?? '').replace(/^\?/, ''));
  if (team == null || team === 'all') p.delete('team'); else p.set('team', String(team));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const showUsedKey = (uid) => `sv:run:showUsed:${uid ?? 'anon'}`;

/** Guarded read: private mode / quota / a throwing storage never breaks the page. Default OFF. */
export function readShowUsed(uid, storage = typeof window !== 'undefined' ? window : null) {
  try { return storage?.localStorage?.getItem(showUsedKey(uid)) === '1'; } catch { return false; }
}
export function writeShowUsed(uid, on, storage = typeof window !== 'undefined' ? window : null) {
  try { storage?.localStorage?.setItem(showUsedKey(uid), on ? '1' : '0'); return true; } catch { return false; }
}

/** useSyncExternalStore subscription: another tab flipping the box lands here. Guarded like the reads. */
export function subscribeShowUsed(cb) {
  try { window.addEventListener('storage', cb); return () => window.removeEventListener('storage', cb); } catch { return () => {}; }
}
