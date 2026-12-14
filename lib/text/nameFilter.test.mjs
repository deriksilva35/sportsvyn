// lib/text/nameFilter.test.mjs - the display-name filter: leetspeak and spacing are seen through, and ordinary
// words that merely CONTAIN a bad one (the Scunthorpe problem) are left alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFilteredName, normalizeName } from './nameFilter.js';
import { cleanBracketName, NAME_MAX } from '../bracketGame/names.js';

test('leetspeak is undone: 0 o, 1 i, 3 e, 4 a, 5 s, @ a, $ s', () => {
  assert.equal(normalizeName('5h1t'), 'shit');
  assert.equal(normalizeName('@$$'), 'ass');
  assert.equal(normalizeName('C4t 5'), 'cat s');
  assert.equal(normalizeName('Café X'), 'cafe x');
});

test('the strong ones are caught: plain, leetspeak, spaced out, stretched, inside a longer word', () => {
  for (const bad of ['fuck', 'FUCK you', 'sh1t', '$h1t', 'f u c k', 'f.u.c.k', 'fuuuuck', 'motherfucker', 'what the fuck', 'bullshit',
    'cunt', 'C U N T', 'bitch', 'b1tch', 'asshole', 'n1gger', 'nigger', 'faggot', 'fag', 'retard', 'retarded', 'whore', 'slut', 'tw4t', 'nazi', 'kike', 'chink']) {
    assert.equal(isFilteredName(bad), true, bad);
  }
});

test('Scunthorpe: ordinary words that contain a bad one pass', () => {
  for (const ok of ['Scunthorpe', 'Scunthorpe United', 'class', 'Classic', 'assassin', 'Assassins Creed', 'Essex', 'Sussex', 'Dickens', 'Hancock', 'Peacock', 'Cockburn',
    'grape', 'drape', 'raccoon', 'Pissarro', 'passion', 'bassist', 'Mass Hit', 'Titans', 'Shiitake Mushrooms', "Dick's Picks", 'Dick Vitale', 'Gamecocks', 'Cocks', 'Shitake', 'Shiitake', 'Shitake Club', 'therapist', 'analyst', 'Bassett', 'Hellfire Club', 'Spice Girls',
    'Chaos', 'Chalk', 'My bracket', 'Upset Special', 'Georgia Dawgs 2026', 'Bracket 3', 'The Fade', 'Top 5', 'T1', 'Pac 12', 'Go Blue']) {
    assert.equal(isFilteredName(ok), false, `${ok} -> ${normalizeName(ok)}`);
  }
});

test('cleanBracketName: trim + collapse, 1-30 characters, control characters, the filter', () => {
  assert.deepEqual(cleanBracketName('  Chaos   Mode  '), { ok: true, name: 'Chaos Mode' });
  assert.equal(cleanBracketName('').reason, 'empty');
  assert.equal(cleanBracketName(' \n\t ').reason, 'empty');
  assert.equal(cleanBracketName(null).reason, 'empty');
  assert.equal(cleanBracketName('x'.repeat(NAME_MAX)).ok, true, '30 is allowed');
  assert.equal(cleanBracketName('x'.repeat(NAME_MAX + 1)).reason, 'too_long');
  assert.equal(cleanBracketName(`${'x'.repeat(29)}  y`).reason, 'too_long', 'length counts AFTER the collapse: 29 + 1 + 1');
  assert.equal(cleanBracketName(`${'x'.repeat(28)}  y`).ok, true, '28 + 1 + 1 = 30');
  assert.equal(cleanBracketName('a\u0007b').reason, 'chars');
  assert.equal(cleanBracketName('<b>hi</b>').reason, 'chars');
  assert.equal(cleanBracketName('what the f u c k').reason, 'filtered');
  assert.equal(cleanBracketName('Scunthorpe').ok, true);
  const r = cleanBracketName('fuck');
  assert.doesNotMatch(r.line, /fuck/i, 'the refusal never repeats the word');
  assert.equal(cleanBracketName('\u{1F3C8} Chalk').ok, true, 'an emoji is a character, not a control character');
  assert.equal(cleanBracketName('\u{1F3C8}'.repeat(30)).ok, true, 'counted by character, not UTF-16 unit');
});
