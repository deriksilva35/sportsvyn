// lib/run/previewSet.test.mjs - which test run a contest is in (PURE).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewSetOf } from './previewSet.js';

test('previewSetOf: a real round and an unnamed preview are the same "" set; a named preview is its own', () => {
  assert.equal(previewSetOf(null), '');
  assert.equal(previewSetOf({ meta: {} }), '');
  assert.equal(previewSetOf({ meta: { preview: true } }), '', 'NFL TEST 263/264 keep the unnamed set');
  assert.equal(previewSetOf({ meta: { preview: true, preview_set: 'nfl-wk' } }), 'nfl-wk');
  assert.equal(previewSetOf({ meta: { preview: false, preview_set: 'nfl-wk' } }), '', 'a real round is never in a test run');
  assert.equal(previewSetOf({ meta: { preview: 'true', preview_set: 'x' } }), '', 'only a boolean true is a preview (isRunPreview)');
});
