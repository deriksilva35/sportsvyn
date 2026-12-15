// The iPhone Duo's inner display (~1150pt wide), 15 Dec: the app bar spans the screen, the header pays its side
// insets, every page the app reaches opts into viewport-fit:cover, and Run's join step recommends the linked six.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (css, sel) => {
  const m = strip(css).match(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  return m ? m[2] : '';
};

test('the app bar is full width: no max-width, tabs kept to the middle 640px, side insets paid', () => {
  const bar = rule(src('components/shell/apptab.css'), '.apptab');
  assert.doesNotMatch(bar, /max-width/);
  assert.doesNotMatch(bar, /margin:\s*0 auto/);
  assert.match(bar, /left: 0; right: 0; bottom: 0/);
  assert.match(bar, /padding-left: max\(calc\(4px \+ env\(safe-area-inset-left\)\), calc\(\(100% - 640px\) \/ 2\)\)/);
  assert.match(bar, /padding-right: max\(calc\(4px \+ env\(safe-area-inset-right\)\), calc\(\(100% - 640px\) \/ 2\)\)/);
});

test('every page the app reaches from the tabs and the CFP games resolves safe-area insets in the shell', () => {
  for (const rel of ['app/games/page.js', 'app/scores/page.js', 'app/leagues/page.js', 'app/rankings/page.js', 'app/you/page.js',
    'app/run/cfp/page.js', 'app/run/cfp/join/page.js', 'app/bracket/cfp/page.js', 'app/bracket/cfp/join/page.js']) {
    assert.match(src(rel), /export async function generateViewport\(\) \{\s*return simViewport\(await resolveShellMode\(\)\);/, rel);
  }
});

test('Run join: "Same six as my Sportsvyn contest" carries RECOMMENDED and stays the default', () => {
  const s = src('components/run/cfp/RunJoinStep.js');
  assert.match(s, /useState\('linked'\)/);
  assert.match(s, /opt\('linked', 'Same six as my Sportsvyn contest',[\s\S]*?\{ recommended: true \}\)/);
  assert.doesNotMatch(s.match(/opt\('own'[^\n]*/)[0], /recommended/);
  assert.match(rule(src('app/bracket/cfp/join.css'), '.jf-rec'), /background: var\(--arcade-volt\)/);
});
