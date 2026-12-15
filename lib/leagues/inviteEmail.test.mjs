// lib/leagues/inviteEmail.test.mjs - the league invite email (PURE): what a forwarded copy must carry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInviteEmail, gameBlocks, settingLines, lockText, inviteLink, COPY } from './inviteEmail.js';
import { contestLockLabel } from '../time/contestLock.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOCK = '2026-12-19T01:00:00Z';   // Fri Dec 18, 5:00 PM PT (a fixed instant, not "now": it is an input, never compared with the clock)
const ROUNDS = [{ label: 'First round', points: 10 }, { label: 'Title', points: 80 }];
const ABOUTS = {
  'run:cfb': 'QB, RB, two WRs and two FLEXes from the CFP teams still alive. Anyone you use is gone.',
  'pickem:nfl': 'Call every NFL game on the board, straight up. The line is shown, never required.',
  'daily:all': 'Twelve teams from one past NFL season. Fill eight slots in three minutes.',
};
const CREW = {
  name: 'Sunday Crew', joinCode: 'KQ7M2X', token: 'tok-abc123', creatorName: 'Derik Silva', scope: 'crew',
  games: [{ game_type: 'bracket', sport: 'cfb' }, { game_type: 'run', sport: 'cfb' }],
  settings: { span: 'season', scoring: 'rank', format: 'table', maxMembers: 12 },
  abouts: ABOUTS, bracket: { rules: { maxEntries: 1, preset: 'standard', roundPoints: null, tiebreak: 'title' }, rounds: ROUNDS },
  locks: { 'bracket:cfb': LOCK, 'run:cfb': LOCK },
};
const SINGLE = { ...CREW, name: 'Pick Club', scope: 'league', games: [{ game_type: 'pickem', sport: 'nfl' }], bracket: null, locks: {} };

test('CFP subject and intro, the code, the link written out, where to type it, and the signature', () => {
  const m = buildInviteEmail(CREW);
  assert.equal(m.subject, 'Join "Sunday Crew" on Sportsvyn: NCAA playoffs');
  for (const part of [m.html, m.text]) {
    assert.ok(part.includes('KQ7M2X'), 'join code');
    assert.ok(part.includes('https://sportsvyn.com/j/tok-abc123'), 'invite link as plain URL text');
    assert.ok(part.includes('sportsvyn.com \u2192 Leagues \u2192 Join'), 'where to type the code');
  }
  assert.ok(m.text.includes("You're invited to Sunday Crew, a private league for the College Football Playoff."));
  assert.ok(m.text.includes('1. Tap: https://sportsvyn.com/j/tok-abc123'));
  assert.ok(m.text.includes('2. Sign in (Apple, Google or email)'));
  assert.ok(m.text.includes('Your picks here count on the Sportsvyn board too.'));
  assert.ok(m.text.trimEnd().endsWith('See you on the board.\nDerik Silva'), 'display name, no leading dash');
  assert.ok(!m.text.includes('- Derik'));
  assert.equal(m.link, inviteLink('tok-abc123'));
  assert.match(m.html, /<a href="https:\/\/sportsvyn\.com\/j\/tok-abc123"[^>]*>https:\/\/sportsvyn\.com\/j\/tok-abc123<\/a>/, 'the anchor text IS the URL');
  assert.match(m.html, /font-size:40px[^"]*"[^>]*data-join-code/, 'the code is in big type');
});

test('a league with no CFP game keeps the plain subject and intro', () => {
  const m = buildInviteEmail(SINGLE);
  assert.equal(m.subject, 'Join "Pick Club" on Sportsvyn');
  assert.ok(m.text.includes("You're invited to Pick Club, a private league on Sportsvyn."));
  assert.ok(!m.text.includes('College Football Playoff'));
});

test('both lock lines are spelled by contestLockLabel, exactly, and the old head line is gone', () => {
  const want = contestLockLabel(LOCK);
  assert.match(want, /^Fri Dec 18 \u00b7 5:00 PM PT$/);
  assert.equal(lockText(LOCK), want);
  const m = buildInviteEmail(CREW);
  for (const part of [m.text, m.html]) {
    assert.ok(part.includes(`Brackets lock ${want}.`));
    assert.ok(part.includes(`First game ${want}.`));
    assert.ok(!part.includes('Dec 18,'), 'no comma rewrite');
    assert.ok(!/Picks lock/.test(part), 'no head lock line');
  }
});

test('a crew with Bracket CFP + Run CFP gets the architect blocks, in order, and only the games it has', () => {
  assert.deepEqual(gameBlocks(CREW).map((b) => b.title), ['NCAA Bracket Challenge', 'NCAA Playoff Fantasy']);
  const m = buildInviteEmail(CREW);
  assert.ok(m.text.includes('NCAA Bracket Challenge: Pick the winner of every game. Points double each round (10/80). Tiebreaker: guess the title game score.'));
  assert.ok(m.text.includes('NCAA Playoff Fantasy: Each round, pick six players (QB, RB, 2 WR, 2 FLEX).'));
  assert.ok(m.text.includes("Use a player once and he's gone for the rest of the playoffs."));
  const withPickem = buildInviteEmail({ ...CREW, games: [...CREW.games, { game_type: 'pickem', sport: 'nfl' }] });
  assert.ok(withPickem.text.includes(ABOUTS['pickem:nfl']), 'another game keeps its existing one-liner');
});

test('a single-game league: one block, the existing one-liner, no bracket', () => {
  const m = buildInviteEmail(SINGLE);
  assert.deepEqual(gameBlocks(SINGLE).map((b) => b.title), ["Pick'em \u00b7 NFL"]);
  assert.ok(m.text.includes(ABOUTS['pickem:nfl']));
  assert.ok(!m.text.includes('Bracket'));
  assert.ok(!/lock/i.test(m.text), 'no lock line when no game has one');
});

test('signature rule: display name first, @handle only when there is no name', () => {
  assert.ok(buildInviteEmail({ ...SINGLE, creatorName: 'Derik Silva' }).text.trimEnd().endsWith('Derik Silva'));
  assert.ok(buildInviteEmail({ ...SINGLE, creatorName: '@derik' }).text.trimEnd().endsWith('See you on the board.\n@derik'));
});

test("custom scoring folds into the Bracket line; entries and members are a short line; defaults say nothing", () => {
  const custom = { ...CREW, settings: { ...CREW.settings, maxMembers: 20 }, bracket: { rounds: ROUNDS, rules: { maxEntries: 3, preset: 'custom', roundPoints: [1, 5], tiebreak: 'total' } } };
  const m = buildInviteEmail(custom);
  assert.match(m.text, /NCAA Bracket Challenge: Pick the winner of every game\. Scoring: Custom\. You set the points for each round\. Points per round: First round 1, Title 5\. Tiebreaker: Closest title-game total wins a tie/);
  assert.ok(!m.text.includes('Points double'));
  assert.deepEqual(settingLines(custom), ['Brackets per member: 3.', 'Up to 20 members.']);
  assert.ok(m.html.includes('Brackets per member: 3.'));
  // 15 Dec: a pick-your-own league's default cap is 100, so 100 says nothing and a 12 cap is now worth a line.
  assert.deepEqual(settingLines({ ...CREW, settings: { ...CREW.settings, maxMembers: 100 } }), []);
  assert.deepEqual(settingLines(CREW), ['Up to 12 members.']);
  assert.deepEqual(settingLines({ ...SINGLE, games: [{ game_type: 'draft', sport: 'nfl' }], settings: { ...SINGLE.settings, maxMembers: 12 } }), [], 'a draft league keeps 12 as its default');
  assert.ok(!buildInviteEmail({ ...CREW, settings: { ...CREW.settings, maxMembers: 100 } }).text.includes('settings'));
});

test('FORWARDABLE: no image, no pixel, no tracking, no button-only link, both parts present', () => {
  for (const input of [CREW, SINGLE]) {
    const m = buildInviteEmail(input);
    assert.ok(m.html.length > 0 && m.text.length > 0);
    assert.ok(!/<img\b/i.test(m.html), 'no <img> (no tracking pixel)');
    assert.ok(!/<script|<iframe|<link\b|background-image|url\(/i.test(m.html));
    assert.ok(!/utm_|\/api\/email\/click|[?&]c=|open\.gif|pixel/i.test(m.html + m.text), 'no click or open tracking');
    // every href in the html is written out in the text
    for (const [, href] of m.html.matchAll(/href="([^"]+)"/g)) assert.ok(m.text.includes(href), `${href} is plain text too`);
    // every anchor's visible text is its own URL (nothing hides behind "Join now")
    for (const [, href, label] of m.html.matchAll(/<a href="([^"]+)"[^>]*>([^<]*)<\/a>/g)) assert.equal(label, href);
  }
});

test('the HTML escapes a league name', () => {
  const m = buildInviteEmail({ ...SINGLE, name: '<b>"Hot" & Cold</b>' });
  assert.ok(!m.html.includes('<b>"Hot"'));
  assert.ok(m.html.includes('&lt;b&gt;&quot;Hot&quot; &amp; Cold&lt;/b&gt;'));
});

test('the email names no data vendor, and says nothing in its copy block that the guard would refuse', () => {
  const m = buildInviteEmail(CREW);
  assert.ok(!/\b(BDL|BALLDONTLIE|SportsData|CFBD|nflverse)\b/i.test(m.html + m.text + JSON.stringify(COPY)));
  assert.match(readFileSync(path.join(REPO, 'lib/leagues/inviteEmail.js'), 'utf8'), /COPY - swap these strings/);
});

test('a Run CFP-only league (League · The Run · CFP): only the Run block, no bracket block or bracket lock', () => {
  const runOnly = { ...CREW, name: 'Silva NCAA Fantasy', scope: 'league', games: [{ game_type: 'run', sport: 'cfb' }], bracket: null, locks: { 'run:cfb': LOCK } };
  const blocks = gameBlocks(runOnly);
  assert.deepEqual(blocks.map((b) => b.key), ['run:cfb']);
  const mail = buildInviteEmail(runOnly);
  for (const body of [mail.text, mail.html]) {
    assert.ok(body.includes(COPY.runTitle), 'the Run block is there');
    assert.ok(!body.includes(COPY.bracketTitle), 'no bracket block');
    assert.ok(!body.includes('Brackets lock'), 'no bracket lock line');
  }
});

test('the invite send reads the league\'s OWN game rows: the bracket block needs a bracket row (no Run CFP alias)', () => {
  const src = readFileSync(path.join(REPO, 'lib/leagues/inviteEmailSend.js'), 'utf8');
  assert.match(src, /FROM player_league_games WHERE league_id/);
  assert.match(src, /games\.some\(\(g\) => g\.game_type === 'bracket'\)/);
  assert.doesNotMatch(src, /boardLeagues|playsGame|GAME_ALIASES/);
});
