// lib/coins/launchRules.test.mjs - /coins/rules in launch mode (COINS_DRAW off) prints NO placeholder, NO
// sweepstakes official-rules text, NO prize amount, and carries the notice and the address; the full rules, with
// every "[...]" placeholder, live only in components/coins/RulesFull.js and render only when COINS_DRAW=on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launchText, LAUNCH_ADDRESS, LAUNCH_NOTICE } from './launchRules.js';
import { POINTS } from './rules.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const PLACEHOLDER = /\[[A-Z][A-Z ,'-]+\]/;

test('LAUNCH PAGE: no "[" placeholder, no official-rules sweepstakes text, no prize amount; has the line and the address', () => {
  const t = launchText();
  assert.equal(t.includes('['), false, 'no bracket anywhere');
  for (const bad of [/official rules v/i, /sweepstakes/i, /no purchase/i, /LEGAL ENTITY/, /START DATE/, /\$\d/, /gift card/i, /Sportsvyn cap/i, /Form W-9/]) assert.doesNotMatch(t, bad);
  assert.ok(t.includes('Official rules will be posted before the first drawing.'));
  assert.equal(LAUNCH_NOTICE, 'Official rules will be posted before the first drawing.');
  assert.ok(t.includes('3494 Camino Tassajara #1055, Danville CA 94506'));
  assert.equal(LAUNCH_ADDRESS, '3494 Camino Tassajara #1055, Danville CA 94506');
  assert.match(t, /entries into free prize drawings/);
  assert.match(t, /no cash value/);
  assert.match(t, /NCAA Bracket Challenge/); assert.match(t, /NCAA Playoff Fantasy/);
  assert.match(t, /private league board earn no points/);
  assert.match(t, /up to 10 coins a week/);
  for (const v of Object.values(POINTS)) assert.ok(t.includes(String(v)), `the table prints ${v}`);
});

test('THE FULL RULES ARE THE ONLY PLACE THE PLACEHOLDERS LIVE, AND ONLY COINS_DRAW=on RENDERS THEM', () => {
  assert.match(read('../../components/coins/RulesFull.js'), PLACEHOLDER, 'the full rules keep their placeholders');
  for (const f of ['./launchRules.js', '../../components/coins/RulesLaunch.js', '../../app/coins/rules/page.js']) {
    assert.doesNotMatch(read(f), PLACEHOLDER, `${f} has no placeholder`);
  }
  const page = read('../../app/coins/rules/page.js');
  assert.match(page, /coinsDrawEnabled\(\) \? <RulesFull \/> : <RulesLaunch \/>/);
  assert.equal((page.match(/import RulesFull|<RulesFull/g) ?? []).length, 2, 'RulesFull is imported and rendered once, under the draw flag');
  const launch = read('../../components/coins/RulesLaunch.js');
  assert.equal(/RulesFull/.test(launch), false);
});
