// lib/coins/launchRules.js - /coins/rules in LAUNCH MODE (COINS=on, COINS_DRAW off), PURE copy.
// Until the drawing is live there are no official rules to post: no entity, no start date, no placeholder, no
// prize amount. Only what coins are and how they are earned, the point table from lib/coins/rules.js, and the
// promise that the official rules come first. The full rules (components/coins/RulesFull.js, with its bracketed
// placeholders) render only when COINS_DRAW=on - lib/coins/launchRules.test.mjs holds both halves.

import { POINTS, POINTS_PER_COIN, WEEK_CAP, MIN_ENTRANTS } from './rules.js';

export const LAUNCH_ADDRESS = '3494 Camino Tassajara #1055, Danville CA 94506';
export const LAUNCH_NOTICE = 'Official rules will be posted before the first drawing.';

export const launchTable = () => [
  ['First game you play in a week (any game)', `${POINTS.firstPlay} (one coin on the spot)`],
  ['Each contest you finish that settles', POINTS.settled],
  [`Finish in the top 25% (needs ${MIN_ENTRANTS} players)`, POINTS.top25],
  [`Finish in the top 10% (needs ${MIN_ENTRANTS} players)`, POINTS.top10],
  [`Finish 1st, 2nd or 3rd (needs ${MIN_ENTRANTS} players)`, POINTS.top3],
  [`Win a contest outright (needs ${MIN_ENTRANTS} players)`, POINTS.win],
  ['Play in 3 weeks in a row (awarded at the third)', POINTS.streak3],
];

export const launchSections = () => [
  { h: 'What coins are', p: ['Coins are entries into free prize drawings. They have no cash value, are never sold, and cannot be bought, traded or exchanged. Playing is always free.'] },
  { h: 'How you earn them', p: [
    `Every game you play fills your coin meter with points. Every ${POINTS_PER_COIN} points makes one coin, and you can earn up to ${WEEK_CAP} coins a week. Points past the cap stay in your meter for next week.`,
  ], table: true },
  { h: 'The special games', p: [
    `The NCAA Bracket Challenge and NCAA Playoff Fantasy are special games: you earn points for playing and finishing them even when fewer than ${MIN_ENTRANTS} people are in. Finish-place points (top 25%, top 10%, top 3, win) still need ${MIN_ENTRANTS} players, like every other game.`,
  ] },
  { h: 'Sportsvyn contests only', p: ['Coins come only from the Sportsvyn contest in each game. Results on a private league board earn no points.'] },
];

/** Every string the launch page prints, joined - what the test scans. */
export const launchText = () => [
  ...launchSections().flatMap((s) => [s.h, ...s.p]),
  ...launchTable().flat().map(String),
  LAUNCH_NOTICE, LAUNCH_ADDRESS,
].join('\n');
