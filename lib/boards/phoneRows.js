// lib/boards/phoneRows.js - THE CFP BOARDS ON A PHONE (<600px, 15 Dec): # · player · TOTAL, with what the wide table
// spreads across columns folded into one small line under the name. PURE.

/** The viewer's own row names them: "alisilva (you)", never a bare "you". */
export const youName = (handle) => (handle ? `${handle} (you)` : 'You');

/** RD1 -> Rd1, SEMIS -> Semis, FINAL -> Final; short caps (QF, WC, DIV) and multi-word heads stay as they are. */
export function roundWord(short) {
  const s = String(short ?? '');
  if (!s || /\s/.test(s) || /^[A-Z]{1,3}$/.test(s)) return s;
  return s.charAt(0) + s.slice(1).toLowerCase();
}

/** One round's cell, as the wide table shows it: – / set / DNF / points. */
export const roundCell = (c) => (c == null ? '–' : c.kind === 'set' ? 'set' : c.kind === 'dnf' ? 'DNF' : String(c.points ?? '–'));

/** "Rd1 set · QF – · Semis – · Final –" (points once scored). */
export const phoneRoundLine = (columns = [], rounds = {}) =>
  columns.map((c) => `${roundWord(c.short)} ${roundCell(rounds?.[c.round])}`).join(' · ');

/** The bracket's line: "Champ Oregon · Max 180". */
export const phoneBracketLine = (row) => `Champ ${row?.champ?.name ?? '–'} · Max ${row?.maxLeft ?? '–'}`;
