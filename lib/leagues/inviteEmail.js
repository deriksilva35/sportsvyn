// lib/leagues/inviteEmail.js - THE LEAGUE INVITE EMAIL. PURE: data in, { subject, html, text } out.
// One module so the create email, the owner's re-send and "Copy invite text" cannot disagree.
//
// WRITTEN TO BE FORWARDED. The creator gets it and passes it on, so it carries everything a stranger
// needs: the link AND the link written out, the join code in big type, where to type it, how each
// game plays, and when picks lock (in PT, labelled). No tracking pixel, no open or click tracking,
// no image at all; both an html and a text part.
//
// DATA IN (lib/leagues/inviteEmailSend.js loads it):
//   name, joinCode, token, creatorName, scope ('league' | 'crew')
//   games     [{ game_type, sport }]  the league's player_league_games rows
//   settings  { span, scoring, format, pickFormat, maxMembers }  the league row
//   abouts    { 'run:cfb': 'one line', ... }  each game's existing how-it-works line (playRegistry `about`)
//   bracket   { rules, rounds: [{ label, points, games }] } | null  rules = lib/bracketGame/scoring.js shape
//   locks     { bracket: iso, 'run:cfb': iso, ... }  the contest locks, if any
//
// THE COPY BLOCK below is every sentence this email says. Swap it in one commit.
//   locks     { 'bracket:cfb': iso (the bracket lock), 'run:cfb': iso (the FIRST KICKOFF of the open Run round) }

import { gameName } from './leagueType.js';
import { contestLockLabel } from '../time/contestLock.js';
import { defaultMaxMembers } from './settings.js';
import { DEFAULT_RULES, PRESET_LABEL, PRESET_HELP, TIEBREAK_HELP } from '../bracketGame/scoring.js';
import { EMAIL_PALETTE as C } from '../brand/emailPalette.js';

export const SITE = 'https://sportsvyn.com';
export const inviteLink = (key) => `${SITE}/j/${key}`;

// ===========================================================================
// COPY - swap these strings and nothing else. {name} {code} {lock} {n} are filled in.
// ===========================================================================
export const COPY = Object.freeze({
  subjectCfp: 'Join "{name}" on Sportsvyn: NCAA playoffs',
  subject: 'Join "{name}" on Sportsvyn',
  introCfp: "You're invited to {name}, a private league for the College Football Playoff.",
  intro: "You're invited to {name}, a private league on Sportsvyn.",
  joinHead: 'Join in 1 minute',
  joinStep1: '1. Tap:',
  joinStep2: '2. Sign in (Apple, Google or email)',
  joinOr: 'Or go to sportsvyn.com \u2192 Leagues \u2192 Join and enter code',
  playHead: 'How to play',
  bracketTitle: 'NCAA Bracket Challenge',
  bracketBody: 'Pick the winner of every game. Points double each round ({pts}).',
  bracketScoring: 'Scoring: {label}. {help}',
  bracketCustom: 'Points per round: {pts}.',
  bracketTiebreak: 'Tiebreaker: guess the title game score.',
  bracketTiebreakOther: 'Tiebreaker: {help}',
  bracketLock: 'Brackets lock {lock}.',
  runTitle: 'NCAA Playoff Fantasy',
  runBody: "Each round, pick six players (QB, RB, 2 WR, 2 FLEX). Use a player once and he's gone for the rest of the playoffs. Points add up round by round. Each player locks when his game kicks off.",
  runFirst: 'First game {lock}.',
  fallbackAbout: 'Free to play. Open it on Sportsvyn to see how it works.',
  settingsHead: 'This league\u2019s settings',
  entries: 'Brackets per member: {n}.',
  members: 'Up to {n} members.',
  boardLine: 'Your picks here count on the Sportsvyn board too.',
  closer: 'See you on the board.',
});
// ===========================================================================

const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => (v[k] != null ? String(v[k]) : ''));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The lock line, spelled by contestLockLabel and nothing else: "Fri Dec 18 \u00b7 5:00 PM PT". */
export const lockText = (iso) => (iso ? contestLockLabel(iso) : '');

const BLOCK_ORDER = ['bracket', 'run'];
const isCfp = (games) => games.some((g) => (g.game_type === 'bracket') || (g.game_type === 'run' && g.sport === 'cfb'));

/** The league's games as blocks: [{ key, title, body, lines }], bracket and run first. PURE. */
export function gameBlocks(input) {
  const { games = [], abouts = {}, bracket = null, locks = {} } = input;
  const seen = new Set();
  const rows = games.filter((g) => { const k = `${g.game_type}:${g.sport ?? 'all'}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => {
      const ia = BLOCK_ORDER.indexOf(a.game_type); const ib = BLOCK_ORDER.indexOf(b.game_type);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  return rows.map((g) => {
    const key = `${g.game_type}:${g.sport ?? 'all'}`;
    const about = abouts[key] ?? COPY.fallbackAbout;
    if (g.game_type === 'bracket') {
      const r = bracket?.rules;
      const rounds = bracket?.rounds ?? [];
      const parts = [];
      if (!r || r.preset === DEFAULT_RULES.preset) {
        parts.push(fill(COPY.bracketBody, { pts: rounds.map((x) => x.points).join('/') }));
      } else {
        parts.push('Pick the winner of every game.');
        parts.push(fill(COPY.bracketScoring, { label: PRESET_LABEL[r.preset] ?? r.preset, help: PRESET_HELP[r.preset] ?? '' }).trim());
        if (r.preset === 'custom' && Array.isArray(r.roundPoints)) {
          parts.push(fill(COPY.bracketCustom, { pts: r.roundPoints.map((p, i) => `${rounds[i]?.label ?? `Round ${i + 1}`} ${p}`).join(', ') }));
        }
      }
      parts.push(!r || r.tiebreak === DEFAULT_RULES.tiebreak ? COPY.bracketTiebreak : fill(COPY.bracketTiebreakOther, { help: TIEBREAK_HELP[r.tiebreak] ?? '' }));
      if (locks[key]) parts.push(fill(COPY.bracketLock, { lock: lockText(locks[key]) }));
      return { key, title: COPY.bracketTitle, text: parts.join(' ') };
    }
    if (g.game_type === 'run' && g.sport === 'cfb') {
      const parts = [COPY.runBody];
      if (locks[key]) parts.push(fill(COPY.runFirst, { lock: lockText(locks[key]) }));
      return { key, title: COPY.runTitle, text: parts.join(' ') };
    }
    const parts = [about];
    if (g.game_type === 'run' && locks[key]) parts.push(fill(COPY.runFirst, { lock: lockText(locks[key]) }));
    return { key, title: gameName(g.game_type, g.sport), text: parts.join(' ') };
  });
}

/** Settings that differ from the defaults, as short sentences. PURE. */
export function settingLines(input) {
  const { settings = {}, bracket = null } = input;
  const out = [];
  const n = bracket?.rules?.maxEntries;
  if (n != null && n !== DEFAULT_RULES.maxEntries) out.push(fill(COPY.entries, { n }));
  // A cap only says something when it is not the default for the league's kind of games (12 draft-style, 100 pick-your-own).
  if (settings.maxMembers && Number(settings.maxMembers) !== defaultMaxMembers(input.games ?? [])) out.push(fill(COPY.members, { n: settings.maxMembers }));
  return out;
}

/**
 * @returns {{ subject: string, html: string, text: string, link: string }}
 */
export function buildInviteEmail(input) {
  const { name, joinCode, token } = input;
  const creator = input.creatorName || 'A friend';
  const link = inviteLink(token || joinCode);
  const blocks = gameBlocks(input);
  const settings = settingLines(input);
  const cfp = isCfp(input.games ?? []);
  const v = { name, code: joinCode };
  const subject = fill(cfp ? COPY.subjectCfp : COPY.subject, v);
  const intro = fill(cfp ? COPY.introCfp : COPY.intro, v);

  // ---- text ----
  const t = [];
  t.push(intro);
  t.push(`${COPY.joinHead}\n${COPY.joinStep1} ${link}\n${COPY.joinStep2}\n${COPY.joinOr} ${joinCode}`);
  t.push(`${COPY.playHead}\n\n` + blocks.map((b) => `${b.title}: ${b.text}`).join('\n\n'));
  if (settings.length) t.push(`${COPY.settingsHead}\n${settings.join('\n')}`);
  t.push(COPY.boardLine);
  t.push(`${COPY.closer}\n${creator}`);
  const text = t.join('\n\n') + '\n';

  // ---- html ----
  const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const MONO = "'SF Mono',Menlo,Consolas,'Courier New',monospace";
  const p = (x, extra = '') => `<p style="margin:0 0 10px 0;font-family:${FONT};font-size:16px;line-height:1.5;color:${C.ink};${extra}">${x}</p>`;
  const h2 = (x) => `<p style="margin:0 0 10px 0;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${C.muted};">${esc(x)}</p>`;
  const card = (inner) => `<tr><td style="padding:0 0 16px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};border:1px solid ${C.line};border-radius:6px;"><tr><td style="padding:18px 20px;">${inner}</td></tr></table></td></tr>`;
  const blockHtml = blocks.map((b) => p(`<strong>${esc(b.title)}:</strong> ${esc(b.text)}`, 'margin:0 0 12px 0;')).join('');
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:${C.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
${card(p(esc(intro), 'font-size:18px;font-weight:700;margin:0;'))}
${card(h2(COPY.joinHead)
    + p(esc(COPY.joinStep1), 'margin:0 0 6px 0;')
    + `<p style="margin:0 0 14px 0;font-family:${FONT};font-size:16px;line-height:1.4;word-break:break-all;"><a href="${esc(link)}" style="color:${C.ink};font-weight:700;">${esc(link)}</a></p>`
    + p(esc(COPY.joinStep2), 'margin:0 0 14px 0;')
    + p(esc(COPY.joinOr), 'margin:0 0 6px 0;')
    + `<p style="margin:0;font-family:${MONO};font-size:40px;font-weight:700;letter-spacing:0.14em;color:${C.ink};background:${C.volt};padding:10px 14px;display:inline-block;" data-join-code="1">${esc(joinCode)}</p>`)}
${card(h2(COPY.playHead) + blockHtml)}
${settings.length ? card(h2(COPY.settingsHead) + settings.map((x) => p(esc(x), 'margin:0 0 6px 0;')).join('')) : ''}
<tr><td style="padding:4px 4px 0 4px;">${p(esc(COPY.boardLine), `color:${C.muted};`)}${p(esc(COPY.closer), 'margin:0;')}${p(esc(creator), 'font-weight:700;')}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, html, text, link };
}
