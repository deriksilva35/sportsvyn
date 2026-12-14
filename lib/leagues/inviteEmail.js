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

import { gameName, scopeOptions } from './leagueType.js';
import { summaryLine } from './settings.js';
import { contestLockLabel } from '../time/contestLock.js';
import { DEFAULT_RULES, PRESET_LABEL, PRESET_HELP, TIEBREAK_LABEL, TIEBREAK_HELP } from '../bracketGame/scoring.js';
import { EMAIL_PALETTE as C } from '../brand/emailPalette.js';

export const SITE = 'https://sportsvyn.com';
export const inviteLink = (key) => `${SITE}/j/${key}`;

// ===========================================================================
// COPY - swap these strings and nothing else. {name} {creator} {lock} {code} are filled in.
// ===========================================================================
export const COPY = Object.freeze({
  subject: "Join '{name}' on Sportsvyn",
  lead: '{creator} started {name} on Sportsvyn and wants you in.',
  leadCrew: '{creator} started a crew, {name}, on Sportsvyn and wants you in.',
  crewLine: scopeOptions({ name: '', board: '' }).find((o) => o.key === 'crew').body,
  deadline: 'Picks lock {lock}',
  joinHead: 'How to join',
  joinLink: 'Open the link:',
  joinCode: 'Or use the join code:',
  joinWhere: 'sportsvyn.com → Leagues → Join',
  joinFree: 'Free, an email and a handle.',
  playHead: 'How to play',
  settingsHead: 'This league’s settings',
  bracket: {
    title: 'The Bracket · CFP',
    lines: [
      'Pick the winner of every playoff game before the first kickoff. Later rounds are worth more.',
      'Each pick flows forward: the teams you pick are the teams you choose between in the next round.',
      'Guess the title game score. It breaks ties.',
    ],
    rounds: 'Points per right pick: {rounds}.',
    lock: 'Bracket picks lock {lock}.',
  },
  run: {
    lines: [
      'Each player locks when his team kicks off. Until then you can swap him.',
      'Once his team kicks off, a player you used is burned for the rest of the playoffs.',
      'Weekly PPR scoring. An empty slot scores 0.',
    ],
    lock: 'The next round locks {lock}.',
  },
  fallbackAbout: 'Free to play. Open it on Sportsvyn to see how it works.',
  signoff: '- {creator}',
  forwardNote: 'Forward this to your group. Anyone can join with the link or the code.',
  bracketSettings: {
    entries: 'Brackets per member: {n}.',
    scoring: 'Scoring: {label}. {help}',
    custom: 'Points per round: {pts}.',
    tiebreak: 'Tiebreak: {label}. {help}',
  },
  members: 'Up to {n} members.',
});
// ===========================================================================

const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => (v[k] != null ? String(v[k]) : ''));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** "Fri Dec 18, 5:00 PM PT" - the one lock spelling (lib/time/contestLock.js), comma for the dot. */
export const lockText = (iso) => (iso ? contestLockLabel(iso).replace(/\s*·\s*/, ', ') : '');

const BLOCK_ORDER = ['bracket', 'run'];

/** The league's games as blocks: [{ key, title, lines: [string], lock }], bracket and run first. PURE. */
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
      const lines = [...COPY.bracket.lines];
      if (bracket?.rounds?.length) lines.splice(1, 0, fill(COPY.bracket.rounds, { rounds: bracket.rounds.map((r) => `${r.label} ${r.points}`).join(', ') }));
      return { key, title: COPY.bracket.title, lines, lock: locks[key] ? fill(COPY.bracket.lock, { lock: lockText(locks[key]) }) : null, lockIso: locks[key] ?? null };
    }
    if (g.game_type === 'run' && (g.sport === 'cfb' || g.sport === 'nfl')) {
      return { key, title: gameName('run', g.sport), lines: [about, ...COPY.run.lines], lock: locks[key] ? fill(COPY.run.lock, { lock: lockText(locks[key]) }) : null, lockIso: locks[key] ?? null };
    }
    return { key, title: gameName(g.game_type, g.sport), lines: [about], lock: null, lockIso: null };
  });
}

/** This league's own settings, as sentences. Empty when nothing was set beyond the defaults. PURE. */
export function settingLines(input) {
  const { games = [], settings = {}, bracket = null } = input;
  const out = [];
  const keys = [...new Set(games.map((g) => g.game_type))];
  const summary = summaryLine({ games: keys, span: settings.span, scoring: settings.scoring, format: settings.format, pickFormat: settings.pickFormat });
  if (summary) out.push(summary + '.');
  if (settings.maxMembers) out.push(fill(COPY.members, { n: settings.maxMembers }));
  const r = bracket?.rules;
  if (r) {
    if (r.maxEntries !== DEFAULT_RULES.maxEntries) out.push(fill(COPY.bracketSettings.entries, { n: r.maxEntries }));
    if (r.preset !== DEFAULT_RULES.preset) {
      out.push(fill(COPY.bracketSettings.scoring, { label: PRESET_LABEL[r.preset] ?? r.preset, help: PRESET_HELP[r.preset] ?? '' }).trim());
      if (r.preset === 'custom' && Array.isArray(r.roundPoints)) {
        const labels = (bracket.rounds ?? []).map((x) => x.label);
        out.push(fill(COPY.bracketSettings.custom, { pts: r.roundPoints.map((p, i) => `${labels[i] ?? `Round ${i + 1}`} ${p}`).join(', ') }));
      }
    }
    if (r.tiebreak !== DEFAULT_RULES.tiebreak) out.push(fill(COPY.bracketSettings.tiebreak, { label: TIEBREAK_LABEL[r.tiebreak] ?? r.tiebreak, help: TIEBREAK_HELP[r.tiebreak] ?? '' }).trim());
  }
  return out;
}

/** The earliest lock among the games, or null. */
const firstLock = (blocks) => blocks.map((b) => b.lockIso).filter(Boolean).sort()[0] ?? null;

/**
 * @returns {{ subject: string, html: string, text: string, link: string, deadlineIso: string|null }}
 */
export function buildInviteEmail(input) {
  const { name, joinCode, token, scope = 'league' } = input;
  const creator = input.creatorName || 'A friend';
  const link = inviteLink(token || joinCode);
  const blocks = gameBlocks(input);
  const settings = settingLines(input);
  const deadlineIso = firstLock(blocks);
  const deadline = deadlineIso ? fill(COPY.deadline, { lock: lockText(deadlineIso) }) + '.' : null;
  const v = { name, creator };
  const subject = fill(COPY.subject, v);
  const lead = fill(scope === 'crew' ? COPY.leadCrew : COPY.lead, v);

  // ---- text ----
  const t = [];
  t.push(lead);
  if (scope === 'crew') t.push(COPY.crewLine);
  if (deadline) t.push(deadline);
  t.push(`${COPY.joinHead.toUpperCase()}\n${COPY.joinLink}\n${link}\n\n${COPY.joinCode}\n${joinCode}\n\n${COPY.joinWhere}\n${COPY.joinFree}`);
  t.push(`${COPY.playHead.toUpperCase()}\n\n` + blocks.map((b) => `${b.title}\n${b.lines.join('\n')}${b.lock ? `\n${b.lock}` : ''}`).join('\n\n'));
  if (settings.length) t.push(`${COPY.settingsHead.toUpperCase()}\n${settings.join('\n')}`);
  t.push(`${COPY.forwardNote}\n\n${fill(COPY.signoff, v)}`);
  const text = t.join('\n\n') + '\n';

  // ---- html ----
  const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const MONO = "'SF Mono',Menlo,Consolas,'Courier New',monospace";
  const p = (s, extra = '') => `<p style="margin:0 0 10px 0;font-family:${FONT};font-size:16px;line-height:1.5;color:${C.ink};${extra}">${s}</p>`;
  const h2 = (s) => `<p style="margin:0 0 10px 0;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${C.muted};">${esc(s)}</p>`;
  const card = (inner) => `<tr><td style="padding:0 0 16px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};border:1px solid ${C.line};border-radius:6px;"><tr><td style="padding:18px 20px;">${inner}</td></tr></table></td></tr>`;
  const blockHtml = blocks.map((b) => `<div style="margin:0 0 16px 0;">`
    + `<p style="margin:0 0 6px 0;font-family:${FONT};font-size:17px;font-weight:700;color:${C.ink};">${esc(b.title)}</p>`
    + b.lines.map((l) => p(esc(l), 'margin:0 0 6px 0;')).join('')
    + (b.lock ? p(esc(b.lock), 'font-weight:700;margin:0 0 6px 0;') : '')
    + `</div>`).join('');
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:${C.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
${card(p(esc(lead), 'font-size:18px;font-weight:700;') + (scope === 'crew' ? p(esc(COPY.crewLine)) : '') + (deadline ? p(esc(deadline), 'font-weight:700;margin:0;') : ''))}
${card(h2(COPY.joinHead)
    + p(esc(COPY.joinLink), 'margin:0 0 6px 0;')
    + `<p style="margin:0 0 14px 0;font-family:${FONT};font-size:16px;line-height:1.4;word-break:break-all;"><a href="${esc(link)}" style="color:${C.ink};font-weight:700;">${esc(link)}</a></p>`
    + p(esc(COPY.joinCode), 'margin:0 0 6px 0;')
    + `<p style="margin:0 0 14px 0;font-family:${MONO};font-size:40px;font-weight:700;letter-spacing:0.14em;color:${C.ink};background:${C.volt};padding:10px 14px;display:inline-block;" data-join-code="1">${esc(joinCode)}</p>`
    + p(esc(COPY.joinWhere), 'font-weight:700;margin:0 0 6px 0;')
    + p(esc(COPY.joinFree), `color:${C.muted};margin:0;`))}
${card(h2(COPY.playHead) + blockHtml)}
${settings.length ? card(h2(COPY.settingsHead) + settings.map((s) => p(esc(s), 'margin:0 0 6px 0;')).join('')) : ''}
<tr><td style="padding:4px 4px 0 4px;">${p(esc(COPY.forwardNote), `color:${C.muted};`)}${p(esc(fill(COPY.signoff, v)), 'font-weight:700;')}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, html, text, link, deadlineIso };
}
