// lib/run/linkOnly.test.mjs - LINK-ONLY vs LISTED (Derik, 3 Dec): RUN_CFP / RUN_NFL open the pages to
// anyone with the link; only RUN_CFP_LOBBY / RUN_NFL_LOBBY list them (lobby card, pushes). A TEST round
// never pushes. PURE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { footballLobbyOn, footballPushOk, footballFlagOn } from './footballScreens.js';
import { cfpAccess } from './cfpView.js';
import { runBoardHrefFor, previewRoundsLeft } from './leagueView.js';

const OPEN = { RUN_CFP: 'on', RUN_NFL: 'on' };
const LISTED = { ...OPEN, RUN_CFP_LOBBY: 'on', RUN_NFL_LOBBY: 'on' };

test('open by link: the door opens to everyone, the lobby stays empty', () => {
  for (const s of ['cfb', 'nfl']) {
    assert.equal(footballFlagOn(s, OPEN), true);
    assert.equal(footballLobbyOn(s, OPEN), false, `${s}: not listed`);
    assert.equal(footballLobbyOn(s, LISTED), true);
    assert.equal(footballLobbyOn(s, { [s === 'nfl' ? 'RUN_NFL_LOBBY' : 'RUN_CFP_LOBBY']: 'on' }), false, 'a lobby flag alone never lists a closed game');
    assert.deepEqual(cfpAccess({ env: OPEN, userId: null, sport: s }), { view: true, enter: false, mode: 'public' }, 'signed out: look, then sign in');
    assert.equal(cfpAccess({ env: OPEN, userId: 42, sport: s }).enter, true);
  }
});

test('pushes: never for a TEST round, never for an unlisted football game; other sports untouched', () => {
  assert.equal(footballPushOk({ sport: 'nfl', meta: { preview: true } }, LISTED), false);
  assert.equal(footballPushOk({ sport: 'nfl', meta: {} }, OPEN), false);
  assert.equal(footballPushOk({ sport: 'nfl', meta: {} }, LISTED), true);
  assert.equal(footballPushOk({ sport: 'cfb', meta: { preview: true } }, OPEN), false);
  assert.equal(footballPushOk({ sport: 'mlb', meta: {} }, {}), true);
});

test('a joined Run football league lands on its board', () => {
  assert.equal(runBoardHrefFor(7, [{ game_type: 'run', sport: 'nfl' }]), '/run/nfl/board?league=7');
  assert.equal(runBoardHrefFor(8, [{ game_type: 'run', sport: 'cfb' }]), '/run/cfp/board?league=8');
  assert.equal(runBoardHrefFor(9, [{ game_type: 'run', sport: 'mlb' }]), null);
  assert.equal(runBoardHrefFor(9, [{ game_type: 'pickem', sport: 'nfl' }]), null);
});

test('a TEST run says its own rounds left (2), not the real four', () => {
  assert.equal(previewRoundsLeft([{ settled: false }, { settled: false }]), 2);
  assert.equal(previewRoundsLeft([{ settled: true }, { settled: false }]), 1);
  assert.equal(previewRoundsLeft([]), 0);
});
