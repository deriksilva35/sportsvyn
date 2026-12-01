// lib/run/footballScreens.js - the football Run's screens, per sport. PURE.
//
// The CFP (/run/cfp) and the NFL playoffs (/run/nfl) are ONE set of screens
// drawn twice: the same five, the same picker, the same board. What differs is
// a handful of words and where the routes live, and that is all this file holds
// - everything a screen PRINTS that is a rule still comes from the registry
// (lib/run/sports.js) and the engine, never from here.
//
//   screenOf(sport)            { sport, base, eyebrow, name, short, flag, opens, ... }
//   footballFlagOn(sport, env) the sport's own flag (RUN_CFP / RUN_NFL), fail closed
//   isFootballSport(sport)     'cfb' | 'nfl'
//   FOOTBALL_SPORTS            ['cfb', 'nfl']

import { runCfpOn } from './cfpFlag.js';
import { runNflOn } from './nflFlag.js';

export const FOOTBALL_SPORTS = Object.freeze(['cfb', 'nfl']);
export const isFootballSport = (sport) => FOOTBALL_SPORTS.includes(sport);

const SCREENS = Object.freeze({
  cfb: Object.freeze({
    sport: 'cfb',
    base: '/run/cfp',                 // every screen is `${base}`, `${base}/pick` ...
    eyebrow: 'THE RUN · CFP',
    name: 'The Run · CFP',
    short: 'CFP',
    flag: 'RUN_CFP',
    opens: 'Opens with the first round of the College Football Playoff.',
    tail: 'this playoff',
  }),
  nfl: Object.freeze({
    sport: 'nfl',
    base: '/run/nfl',
    eyebrow: 'THE RUN · NFL',
    name: 'The Run · NFL',
    short: 'NFL',
    flag: 'RUN_NFL',
    opens: 'Opens with the Wild Card round of the NFL playoffs.',
    tail: 'this postseason',
  }),
});

/** A football sport's screen words. Throws on a sport that has none. */
export function screenOf(sport = 'cfb') {
  const s = SCREENS[sport];
  if (!s) throw new Error(`The Run screens: no football screens for '${sport}'`);
  return s;
}

/** The sport's own flag. Fail closed, and an unknown sport is off. */
export function footballFlagOn(sport = 'cfb', env = process.env) {
  if (sport === 'nfl') return runNflOn(env);
  if (sport === 'cfb') return runCfpOn(env);
  return false;
}
