// lib/football/nflAdvance.test.mjs - the NFL advance's pure rules: when a stage is over, what the
// import's output says, the journal line, and the poller's kick (a fake sql, a fake launcher).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nflStageDone, parseNflImportOutput, nflJournalLine, nflSeasonOf, nflKickUnitName, NFL_ADVANCE_UNIT,
  nflStageOfRow, kickNflIfStageDone, _resetNflKicks,
} from './nflAdvance.js';
import { stageDone } from './advance.js';

const g = (status, extra = {}) => ({ status, ...extra });

test('A STAGE IS OVER only when the whole round is on the books, one is final, nothing is live', () => {
  assert.equal(nflStageDone('wild_card', Array(6).fill(g('final'))), true);
  assert.equal(nflStageDone('wild_card', Array(5).fill(g('final'))), false, 'five of six listed is not a round');
  assert.equal(nflStageDone('wild_card', [...Array(5).fill(g('final')), g('live')]), false);
  assert.equal(nflStageDone('wild_card', [...Array(5).fill(g('final')), g('scheduled')]), false);
  assert.equal(nflStageDone('wild_card', [...Array(5).fill(g('final')), g('postponed')]), true);
  assert.equal(nflStageDone('super_bowl', [g('final')]), true);
  assert.equal(nflStageDone('conference', [g('final')]), false, 'a conference round is two games');
  assert.equal(nflStageDone('divisional', Array(4).fill(g('cancelled'))), false, 'all called off: nothing final');
  // the CFP's counts are untouched by the NFL's
  assert.equal(stageDone('first_round', Array(4).fill(g('final'))), true);
  assert.equal(stageDone('wild_card', Array(6).fill(g('final'))), false, 'the CFP knows no wild_card');
});

test('SEASON: the January games and the Super Bowl belong to the autumn\'s season', () => {
  assert.equal(nflSeasonOf(new Date('2027-01-17T12:00:00Z')), 2026);
  assert.equal(nflSeasonOf(new Date('2027-02-14T23:30:00Z')), 2026);
  assert.equal(nflSeasonOf(new Date('2026-12-14T12:00:00Z')), 2026);
});

test('THE IMPORT OUTPUT, READ (the shape scripts/nfl-postseason-import.mjs prints)', () => {
  const text = [
    'TARGET x | FP abc | APPLY | seeds from standings',
    '2026: 6 postseason games in our schedule',
    '  round                    games',
    '  Wild Card                  6',
    '  Divisional                 0',
    '  Conference Championship    0',
    '  Super Bowl LXI             0',
    '  placed by: the game\'s week',
    '',
    'APPLIED  staged 6 | seeds 0 | unplaced 1',
    '  the run',
    '    wild_card      CREATED id=7 · 12 clubs alive of 14 · locks 2027-01-16T21:30',
    '    divisional     no-series-yet',
  ].join('\n');
  const s = parseNflImportOutput(text);
  assert.equal(s.applied, true);
  assert.equal(s.staged, 6);
  assert.equal(s.opened.runRounds, 1);
  assert.equal(s.held, null);
  assert.equal(nflJournalLine(s, { trigger: 'event' }), '[nfl-advance] event staged 6 / opened {run rounds 1} / unplaced none');

  const unplaced = parseNflImportOutput(`${text}\n`.replace('  the run', '  COULD NOT PLACE (left as they are):\n    nfl-2026-post-w9-kc-buf  [no week on the game]\n  the run'));
  assert.deepEqual(unplaced.unplaced, ['nfl-2026-post-w9-kc-buf']);
  assert.match(nflJournalLine(unplaced), /UNPLACED nfl-2026-post-w9-kc-buf/);
});

test('HELD: the staging went ahead, the opening did not - and the journal says so', () => {
  const s = parseNflImportOutput([
    '  Wild Card                  6',
    'APPLIED  staged 6 | seeds 0 | unplaced 0',
    '  the run',
    '  HELD  run rounds not opened: seeds not usable for the Wild Card (AFC seed 1 missing)',
  ].join('\n'));
  assert.equal(s.applied, true);
  assert.equal(s.opened.runRounds, 0);
  assert.match(s.held, /^run rounds not opened: seeds not usable/);
  assert.match(nflJournalLine(s, { trigger: 'timer' }), /^\[nfl-advance\] timer staged 6 \/ opened \{run rounds 0\} \/ unplaced none \/ HELD run rounds not opened/);
  assert.equal(nflJournalLine(parseNflImportOutput('REFUSE: database url missing in env'), { trigger: 'manual' }), '[nfl-advance] manual REFUSED: database url missing in env');
  assert.match(nflJournalLine(parseNflImportOutput('nothing'), {}), /DID NOT APPLY/);
});

test('THE KICK: a transient unit named for season + stage, once per stage; a stage not done kicks nothing', async () => {
  assert.equal(nflKickUnitName(2026, 'wild_card'), 'sportsvyn-nfl-advance-kick-2026-wild_card');
  assert.equal(NFL_ADVANCE_UNIT, 'sportsvyn-nfl-advance@event.service');
  assert.equal(nflStageOfRow({ stage: null, week: 2 }, 5), 'divisional', 'before the import: the week names it');
  assert.equal(nflStageOfRow({ stage: 'conference', week: 9 }, 5), 'conference', 'after: the stored stage');
  assert.equal(nflStageOfRow({ stage: null, week: 4 }, 5), null);

  _resetNflKicks();
  const wc = (n, status) => Array.from({ length: n }, (_, i) => ({ id: 100 + i, status, stage: null, week: 1 }));
  let rows = [...wc(6, 'final'), { id: 200, status: 'scheduled', stage: null, week: 2 }];
  const sql = async (strings) => {
    const q = strings.join('?');
    if (/m\.id = ANY/.test(q)) return rows.filter((r) => r.status === 'final').map((r) => ({ id: r.id, season_year: 2026, stage: r.stage, week: r.week }));
    return rows;
  };
  const launched = [];
  const launch = async (season, stage) => { launched.push([season, stage]); return { ok: true }; };
  const fired = new Set();
  let out = await kickNflIfStageDone(sql, [100, 101], { launch, fired });
  assert.deepEqual(out.map((o) => [o.stage, o.reason]), [['wild_card', 'kicked']]);
  assert.deepEqual(launched, [[2026, 'wild_card']]);
  out = await kickNflIfStageDone(sql, [102], { launch, fired });
  assert.equal(out[0].reason, 'already-kicked');
  assert.equal(launched.length, 1, 'once per stage');

  // five of six final: nothing
  rows = [...wc(5, 'final'), { id: 105, status: 'live', stage: null, week: 1 }];
  out = await kickNflIfStageDone(sql, [100], { launch, fired: new Set() });
  assert.equal(out[0].reason, 'stage-not-done');
  // a final that is not an NFL postseason game touches nothing
  rows = [];
  assert.deepEqual(await kickNflIfStageDone(sql, [5], { launch, fired: new Set() }), []);
  // a failed launch is reported, never thrown
  rows = [...wc(6, 'final')];
  out = await kickNflIfStageDone(sql, [100], { launch: async () => { throw new Error('no systemd'); }, fired: new Set() });
  assert.equal(out[0].reason, 'kick-failed');
});
