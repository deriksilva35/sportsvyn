// lib/lint/swallowedCatch.test.mjs - tue-guard (c), the CI gate for swallowed errors.
// See lib/lint/swallowedCatch.mjs for why. Lints the source tree with ONLY the swallowed-catch rule
// (no Next plugins: about 15 s) and compares per-file counts with swallowedCatch.baseline.json.
//   file over its baseline   -> FAIL, the new sites are listed (log the error or let it throw)
//   file under its baseline  -> FAIL until the baseline is lowered (`--write-baseline` below)
// Regenerate after fixing sites:  node lib/lint/swallowedCatch.test.mjs --write-baseline
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ESLint } from 'eslint';
import { SWALLOWED_CATCH, SWALLOWED_CATCH_FILES, SWALLOWED_CATCH_IGNORES } from './swallowedCatch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BASELINE = path.join(ROOT, 'lib/lint/swallowedCatch.baseline.json');

function linter() {
  return new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      { ignores: [...SWALLOWED_CATCH_IGNORES] },
      {
        languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
        linterOptions: { reportUnusedDisableDirectives: 'off' },
        rules: { 'no-restricted-syntax': ['error', ...SWALLOWED_CATCH] },
      },
    ],
  });
}

async function scan() {
  const results = await linter().lintFiles([...SWALLOWED_CATCH_FILES]);
  const counts = {}; const sites = {}; const fatal = [];
  for (const r of results) {
    const f = path.relative(ROOT, r.filePath);
    for (const m of r.messages) {
      if (m.fatal) { fatal.push(`${f}: ${m.message}`); continue; }
      if (m.ruleId !== 'no-restricted-syntax') continue;
      counts[f] = (counts[f] ?? 0) + 1;
      (sites[f] ??= []).push(`${f}:${m.line}  ${m.message.split(':')[0]}: ${m.message.split(':')[1].split(' hides')[0].trim()}`);
    }
  }
  return { counts, sites, fatal, files: results.length };
}

const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

if (process.argv.includes('--write-baseline')) {
  const { counts } = await scan();
  writeFileSync(BASELINE, JSON.stringify(sorted(counts), null, 1) + '\n');
  console.log(`baseline: ${Object.values(counts).reduce((a, b) => a + b, 0)} sites in ${Object.keys(counts).length} files`);
} else {
  test('the rule catches the four swallow shapes and spares a catch that logs', async () => {
    const src = [
      'a.catch(() => null);',            // 1
      'a.catch(() => []);',              // 2
      'a.catch(() => ({}));',            // 3
      'try { f(); } catch (e) {}',       // 4
      'try { f(); } catch {}',           // 5
      'a.catch((e) => { console.error(e); return null; });',
      'a.catch(pageCatch("x"));',
      'a.catch(() => 0);',
      'a.catch(() => [1]);',
      'a.catch(() => ({ ok: false }));',
      'try { f(); } catch (e) { log(e); }',
      'a.then(() => null);',
    ].join('\n');
    const [r] = await linter().lintText(src, { filePath: path.join(ROOT, 'lib/x.js') });
    assert.deepEqual(r.messages.map((m) => m.line), [1, 2, 3, 4, 5]);
  });

  test('eslint.config.mjs uses the same selector list (no drift between editor and gate)', () => {
    const cfg = readFileSync(path.join(ROOT, 'eslint.config.mjs'), 'utf8');
    assert.match(cfg, /from "\.\/lib\/lint\/swallowedCatch\.mjs"/);
    assert.match(cfg, /'no-restricted-syntax': \['warn', \.\.\.SWALLOWED_CATCH\]/);
  });

  test('no swallowed error beyond the 1 Dec 2026 baseline (and the baseline only goes down)', async () => {
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
    const { counts, sites, fatal, files } = await scan();
    assert.ok(files > 1000, `linted only ${files} files: the globs are wrong`);
    assert.deepEqual(fatal, [], 'files the rule could not parse');
    const over = []; const under = [];
    for (const f of new Set([...Object.keys(baseline), ...Object.keys(counts)])) {
      const was = baseline[f] ?? 0; const now = counts[f] ?? 0;
      if (now > was) over.push(`${f}: ${now} (baseline ${was})\n    ${(sites[f] ?? []).join('\n    ')}`);
      else if (now < was) under.push(`${f}: ${now} (baseline ${was})`);
    }
    assert.deepEqual(over, [], `NEW swallowed errors. Log them (pageCatch / recordWithin / console.error) or let them throw:\n${over.join('\n')}`);
    assert.deepEqual(under, [], `Fewer swallowed errors than the baseline - good. Lower it: node lib/lint/swallowedCatch.test.mjs --write-baseline\n${under.join('\n')}`);
  });
}
