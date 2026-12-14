// lib/leagues/inviteEmail.test.mjs - the league invite email (PURE): what a forwarded copy must carry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInviteEmail, gameBlocks, settingLines, lockText, inviteLink, COPY } from './inviteEmail.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOCK = '2026-12-19T01:00:00Z';   // Fri Dec 18, 5:00 PM PT (a fixed instant, not "now": it is an input, never compared with the clock)
const ROUNDS = [{ label: 'First round', points: 10 }, { label: 'Title', points: 80 }];
const ABOUTS = {
  'run:cfb': 'QB, RB, two WRs and two FLEXes from the CFP teams still alive. Anyone you use is gone.',
  'pickem:nfl': 'Call every NFL game on the board, straight up. The line is shown, never required.',
  'daily:all': 'Twelve teams from one past NFL season. Fill eight slots in three minutes.',
};
const CREW = {
  name: 'Sunday Crew', joinCode: 'KQ7M2X', token: 'tok-abc123', creatorName: '@derik', scope: 'crew',
  games: [{ game_type: 'bracket', sport: 'cfb' }, { game_type: 'run', sport: 'cfb' }],
  settings: { span: 'season', scoring: 'rank', format: 'table', maxMembers: 12 },
  abouts: ABOUTS, bracket: { rules: { maxEntries: 1, preset: 'standard', roundPoints: null, tiebreak: 'title' }, rounds: ROUNDS },
  locks: { 'bracket:cfb': LOCK, 'run:cfb': LOCK },
};
const SINGLE = { ...CREW, name: 'Pick Club', scope: 'league', games: [{ game_type: 'pickem', sport: 'nfl' }], bracket: null, locks: {} };

test('subject, the code, the link written out, where to type it, and the signature', () => {
  const m = buildInviteEmail(CREW);
  assert.equal(m.subject, "Join 'Sunday Crew' on Sportsvyn");
  for (const part of [m.html, m.text]) {
    assert.ok(part.includes('KQ7M2X'), 'join code');
    assert.ok(part.includes('https://sportsvyn.com/j/tok-abc123'), 'invite link as plain URL text');
    assert.ok(part.includes('sportsvyn.com → Leagues → Join'), 'where to type the code');
    assert.ok(part.includes('@derik'), 'signed with the creator');
  }
  assert.equal(m.link, inviteLink('tok-abc123'));
  assert.match(m.html, /<a href="https:\/\/sportsvyn\.com\/j\/tok-abc123"[^>]*>https:\/\/sportsvyn\.com\/j\/tok-abc123<\/a>/, 'the anchor text IS the URL');
  assert.match(m.html, /font-size:40px[^"]*"[^>]*data-join-code/, 'the code is in big type');
});

test('the PT lock line is labelled, on the head and on the block', () => {
  assert.equal(lockText(LOCK), 'Fri Dec 18, 5:00 PM PT');
  const m = buildInviteEmail(CREW);
  assert.ok(m.text.includes('Picks lock Fri Dec 18, 5:00 PM PT.'));
  assert.ok(m.html.includes('Picks lock Fri Dec 18, 5:00 PM PT.'));
  assert.ok(m.text.includes('Bracket picks lock Fri Dec 18, 5:00 PM PT.'));
  assert.ok(m.text.includes('The next round locks Fri Dec 18, 5:00 PM PT.'));
});

test('a crew with Bracket CFP + Run CFP gets a block for each, with their own copy', () => {
  const blocks = gameBlocks(CREW);
  assert.deepEqual(blocks.map((b) => b.title), ['The Bracket · CFP', 'The Run · CFP']);
  const m = buildInviteEmail(CREW);
  assert.ok(m.text.includes('Pick the winner of every playoff game before the first kickoff.'));
  assert.ok(m.text.includes('Points per right pick: First round 10, Title 80.'), 'round points from the shape');
  assert.ok(m.text.includes(ABOUTS['run:cfb']), "the Run's own existing one-liner");
  assert.ok(m.text.includes('Each player locks when his team kicks off.'));
  assert.ok(m.text.includes(COPY.crewLine), 'the crew line');
  assert.match(m.text, /started a crew, Sunday Crew,/);
});

test('a single-game league: one block, the existing one-liner, no crew line', () => {
  const m = buildInviteEmail(SINGLE);
  assert.deepEqual(gameBlocks(SINGLE).map((b) => b.title), ["Pick'em · NFL"]);
  assert.ok(m.text.includes(ABOUTS['pickem:nfl']));
  assert.ok(!m.text.includes(COPY.crewLine));
  assert.ok(!m.text.includes('Bracket'), 'no bracket block in a league that does not play it');
  assert.ok(!/Picks lock/.test(m.text), 'no lock line when no game has one');
  assert.match(m.text, /started Pick Club on Sportsvyn/);
});

test('custom bracket scoring and entries show when set, and stay out when they are the defaults', () => {
  const custom = { ...CREW, bracket: { rounds: ROUNDS, rules: { maxEntries: 3, preset: 'custom', roundPoints: [1, 5], tiebreak: 'total' } } };
  const lines = settingLines(custom).join('\n');
  assert.match(lines, /Brackets per member: 3\./);
  assert.match(lines, /Scoring: Custom\./);
  assert.match(lines, /Points per round: First round 1, Title 5\./);
  assert.match(lines, /Tiebreak: Title game total only\./);
  assert.ok(buildInviteEmail(custom).html.includes('Brackets per member: 3.'));
  const plain = settingLines(CREW).join('\n');
  assert.ok(!/Brackets per member|Scoring: |Tiebreak/.test(plain), 'defaults are not announced');
  assert.match(plain, /Up to 12 members\./);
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
