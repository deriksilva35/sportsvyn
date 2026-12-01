// crew/lib/footballAvailability.mjs - "did he play?", PURE (no db, no imports at all).
//
// IT LIVES IN crew/ (CrewOS ops review of #129, 2 Dec 2026): crew/lib is installed on its own (~/crew/lib) and
// imports nothing outside crew/ (crew.test.mjs guards it), so cfp-status owns this rule and the app's player card
// imports it from here (lib/run/footballAvailability.js re-exports it). One rule, one file, no drift.
//
// INPUT is the card's season log: his TEAM's completed games with box rows, NEWEST FIRST, each
// { kickoffAt, dnp } (lib/run/footballLast5.js selectSeason). A game he missed is dnp.
//
// THE RULE: warn when he missed his team's LAST game, or 2+ of the last 5. It is a heads-up, not a
// block - status OUT / OPTED OUT (status.js) still decide who can be added.
//
//   availabilityOf(games) -> { total, played, missed, streak, lastPlayedAt, firstMissedAt,
//                              missedOfLast5, neverPlayed, warn }
//     streak        consecutive missed games counting back from the newest
//     lastPlayedAt  kickoff of the newest game he played (null when he played none)
//     firstMissedAt kickoff of the OLDEST game in that streak
//   availabilityLine(av, fmt)  the amber line, or null          fmt(iso) -> "Oct 24"
//   summaryLine(av, fmt)       "Played 8 of 12 · missed 4 straight since Nov 8", or null

const LAST_N = 5;

export function availabilityOf(games = []) {
  const list = Array.isArray(games) ? games : [];
  const total = list.length;
  const played = list.filter((g) => !g.dnp).length;
  let streak = 0;
  while (streak < total && list[streak].dnp) streak += 1;
  const lastPlayed = list.find((g) => !g.dnp) ?? null;
  const missedOfLast5 = list.slice(0, LAST_N).filter((g) => g.dnp).length;
  return {
    total, played, missed: total - played, streak,
    lastPlayedAt: lastPlayed?.kickoffAt ?? null,
    firstMissedAt: streak > 0 ? list[streak - 1].kickoffAt ?? null : null,
    missedOfLast5,
    neverPlayed: total > 0 && played === 0,
    warn: total > 0 && (list[0].dnp === true || missedOfLast5 >= 2),
  };
}

const plural = (n, one, many) => (n === 1 ? one : many);

/** The amber line, e.g. "Last played Oct 24 · missed 5 straight". Null when there is nothing to warn about. */
export function availabilityLine(av, fmt = (iso) => String(iso)) {
  if (!av?.warn) return null;
  if (av.neverPlayed) return `Has not played in any of his team's ${av.total} ${plural(av.total, 'game', 'games')}`;
  if (av.streak > 0) {
    const when = av.lastPlayedAt ? fmt(av.lastPlayedAt) : null;
    return `${when ? `Last played ${when} · ` : ''}missed ${av.streak} straight`;
  }
  return `Missed ${av.missedOfLast5} of his team's last ${Math.min(LAST_N, av.total)}`;
}

/** The log's summary line above the table. */
export function summaryLine(av, fmt = (iso) => String(iso)) {
  if (!av || !av.total) return null;
  const head = `Played ${av.played} of ${av.total}`;
  if (av.missed === 0) return head;
  if (av.streak > 0) return `${head} · missed ${av.streak} straight${av.firstMissedAt ? ` since ${fmt(av.firstMissedAt)}` : ''}`;
  return `${head} · missed ${av.missed}`;
}
