// lib/text/nameFilter.js - a SMALL profanity / slur check for user-chosen display names. PURE.
//
// Not a moderation system: it stops the obvious. Two rules keep it from punishing innocent names
// (the Scunthorpe problem):
//   - SUBSTRING words are only ones that are not found inside ordinary words (fuck, shit, nigger ...).
//   - everything else matches as a WHOLE WORD only, so "class", "assassin", "Essex", "Scunthorpe",
//     "Hancock", "Dickens", "grape" and "raccoon" all pass.
// Leetspeak is undone first (0 o, 1 i, 3 e, 4 a, 5 s, @ a, $ s), accents are stripped, a run of
// single letters ("f u c k", "f.u.c.k") is joined, and a stretched word (a letter 3+ times, "fuuuck") is checked collapsed.

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's' };

// Found inside no ordinary English word: safe to match anywhere in a token.
const SUBSTRING = ['fuck', 'shit', 'nigger', 'faggot', 'motherfuck', 'cocksuck', 'asshole', 'bitch', 'bollock', 'wetback', 'dumbass', 'jackass'];

// Match only as a whole word (an inflection listed where it matters).
const WHOLE = [
  'cunt', 'cunts', 'pussy', 'twat', 'wank', 'wanker', 'piss', 'pissed',
  'whore', 'whores', 'slut', 'sluts', 'bastard', 'bastards', 'tits', 'fag', 'fags', 'dyke', 'tranny', 'retard', 'retards', 'retarded',
  'nigga', 'niga', 'nigg', 'kike', 'spic', 'chink', 'gook', 'coon', 'beaner', 'paki', 'nazi', 'rape', 'rapist',
  'fuk', 'fck', 'fuq', 'sht',
];

const strip = (s) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
const collapseRuns = (s) => s.replace(/([a-z])\1+/g, '$1');

/** lowercase, accents off, leetspeak undone; every non-letter becomes a space. */
export function normalizeName(raw) {
  const lower = strip(String(raw ?? '')).toLowerCase();
  const mapped = [...lower].map((ch) => LEET[ch] ?? ch).join('');
  return mapped.replace(/[^a-z]+/g, ' ').trim();
}

/** Join a run of single letters ("f u c k" -> "fuck") so spacing does not hide a word. */
function joinSingles(tokens) {
  const out = []; let run = '';
  for (const t of tokens) {
    if (t.length === 1) run += t;
    else { if (run) { out.push(run); run = ''; } out.push(t); }
  }
  if (run) out.push(run);
  return out;
}

// Words that contain a SUBSTRING entry but are ordinary (Dick's Picks, Dick Vitale, Gamecocks and Cocks are
// not on any list: a first name, a mascot and a plural are not slurs). Checked before the substring rule.
const ALLOW = new Set(['shitake', 'shiitake', 'shitakes', 'shiitakes']);

const COLLAPSED_SUB = SUBSTRING.map(collapseRuns);
const COLLAPSED_WHOLE = new Set([...WHOLE].filter((w) => w.length >= 4).map(collapseRuns));
const WHOLE_SET = new Set(WHOLE);

/** true = the name should be refused. */
export function isFilteredName(raw) {
  const norm = normalizeName(raw);
  if (!norm) return false;
  const tokens = joinSingles(norm.split(' '));
  for (const t of tokens) {
    if (ALLOW.has(t)) continue;
    if (WHOLE_SET.has(t)) return true;
    if (SUBSTRING.some((w) => t.includes(w))) return true;
    // A STRETCHED word ("fuuuck": a letter three or more times) is also read collapsed; "shiitake" is not stretched.
    const c = /([a-z])\1{2,}/.test(t) ? collapseRuns(t) : '';
    if (c.length >= 4 && (COLLAPSED_WHOLE.has(c) || COLLAPSED_SUB.some((w) => c.includes(w)))) return true;
  }
  return false;
}
