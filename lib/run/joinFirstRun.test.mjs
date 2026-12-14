// lib/run/joinFirstRun.test.mjs - JOIN-FIRST, THE RUN (Part B, migration 162) against DEV: one six per contest per
// round, the switch, per-contest burn, the per-club lock per contest entry, boards, the house, the readers that
// must never count an EMPTY six, and the gap (no 162 = today's paths).
//
// THE FIXTURE lives in season 2081 at a FAKE NOW (2081-12-20 12:00Z) - every function here takes `now` - so no reader
// running at the real clock ever sees these rounds (opens_at is in 2081). Round 1 (settled, one final) and round 2
// (open: T0-T1 Tuesday, T2-T3 LIVE now). Users, a Run league and a crew are sentinels; after() removes everything
// and asserts it (the league deletes cascade its run_league_sixes rows).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
(function loadEnv(p) {
  let t; try { t = readFileSync(p, 'utf8'); } catch { return; }
  for (const line of t.split('\n')) {
    const s = line.trim(); if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('='); if (eq < 0) continue;
    const k = s.slice(0, eq).trim();
    let v = s.slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
})(path.join(REPO, '.env.local'));
process.env.RUN_CFP = 'on';
process.env.RUN_CFP_LOBBY = 'on';

const { sql } = await import('../db.js');
const LS = await import('./leagueSixes.js');
const { saveRunPick, clearRunPick } = await import('./entry.js');
const { usedPlayers } = await import('./pool.js');
const { runBoard } = await import('./board.js');
const { runLive } = await import('../boards/mlb.js');
const { cfpLive, burnedList } = await import('./cfp.js');
const { unsetForRound, roundSettleAlerts } = await import('./alerts.js');
const { swapTargets } = await import('./statusAlerts.js');
const { loadReader } = await import('../email/morningSend.js');
const { readPlayItems, PLAY_REGISTRY } = await import('../games/playRegistry.js');
const { FEATURED } = await import('../featured.js');
const { createRunLeague, createLeague } = await import('../leagues/core.js');
const { leaveLeague } = await import('../leagues/members.js');
const { joinByInvite } = await import('../leagues/invite.js');
const { answerInvite } = await import('../leagues/leagueInvites.js');
const { joinedHref, isCrewLeague } = await import('../leagues/gameHeadline.js');
const { pickContest, leagueParam, sixHref, joinHref, COUNTS_LINE, notInRoundHref, NOT_IN_ROUND_LINE } = await import('./contestView.js');

const SEASON = 2081;
const NOW = new Date('2081-12-20T12:00:00Z');
const TAG = `runjf-${process.pid}-${Date.now() % 100000}`;
const made = { users: [], leagues: [], matches: [], contests: [] };
let T = []; let R1; let R2;
const U = {};
let L; let CREW;

const pick = (pid, teamId, position = 'QB') => ({ playerId: String(pid), teamId, kind: position, position, name: `P${pid}`, team: 'T' });
const P = (n) => 9_410_000 + n;
const six = async (contestId, uid) => (await sql`SELECT lineup, score FROM contest_entries WHERE contest_id = ${contestId} AND user_id = ${uid}`)[0] ?? null;
const lrow = async (contestId, uid, lg) => (await sql`SELECT * FROM run_league_sixes WHERE contest_id = ${contestId} AND user_id = ${uid} AND league_id = ${lg}`)[0] ?? null;

before(async () => {
  assert.equal(await LS.joinFirstOn('cfb'), true, 'migration 162 is on DEV');
  const [{ id: lgCfb }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  T = (await sql`SELECT id FROM teams WHERE league_id = ${lgCfb} ORDER BY id LIMIT 4`).map((r) => r.id);
  const mk = async (tag, kick, home, away, status) => {
    const [m] = await sql`
      INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase, home_team_id, away_team_id, metadata)
      VALUES (${lgCfb}, ${`${TAG}-${tag}`}, ${kick}, ${status}, ${SEASON}, 'POST', ${home}, ${away}, '{}'::jsonb) RETURNING id`;
    made.matches.push(m.id); return m.id;
  };
  const m1 = await mk('r1', '2081-12-14T20:00:00Z', T[0], T[1], 'final');
  const m2a = await mk('r2a', '2081-12-22T20:00:00Z', T[0], T[1], 'scheduled');
  const m2b = await mk('r2b', '2081-12-20T11:00:00Z', T[2], T[3], 'live');
  const board = (ids) => JSON.stringify(ids.map((id, i) => ({ teamId: id, abbr: `T${i}`, seed: 5 + i, bestOf: 1 })));
  const mc = async (week, round, matchIds, clubs, { settled, opens, locks, day }) => {
    const [c] = await sql`
      INSERT INTO contests (game_type, sport, season_year, week, puzzle_date, board, opens_at, locks_at, settles_at, settled, settled_at, meta)
      VALUES ('run', 'cfb', ${SEASON}, ${week}, ${day}, ${board(clubs)}::jsonb, ${opens}, ${locks}, '2082-01-30T00:00:00Z', ${settled},
              ${settled ? '2081-12-16T00:00:00Z' : null}, ${JSON.stringify({ round, roundIndex: week, matchIds })}::jsonb)
      RETURNING id, sport, season_year, week, board, meta, opens_at, locks_at, settled`;
    made.contests.push(c.id); return c;
  };
  R1 = await mc(1, 'first_round', [m1], [T[0], T[1]], { settled: true, opens: '2081-12-10T00:00:00Z', locks: '2081-12-14T20:00:00Z', day: '2081-12-14' });
  R2 = await mc(2, 'quarterfinal', [m2a, m2b], T, { settled: false, opens: '2081-12-16T00:00:00Z', locks: '2081-12-20T11:00:00Z', day: '2081-12-20' });
  for (const k of ['owner', 'a', 'b', 'c', 'd', 'e', 'house']) {
    const [u] = await sql`INSERT INTO users (handle, name, first_seen_context, is_house) VALUES (${`${TAG}-${k}`}, ${`JF ${k}`}, 'test', ${k === 'house'}) RETURNING id`;
    U[k] = u.id; made.users.push(u.id);
  }
  const lg = await createRunLeague(U.owner, `JF league ${process.pid}`, { sport: 'cfb', season: SEASON });
  assert.equal(lg.ok, true, JSON.stringify(lg));
  L = Number(lg.leagueId ?? lg.id ?? lg.league?.id); made.leagues.push(L);
  const cr = await createLeague(U.owner, `JF crew ${process.pid}`, null, { scope: 'crew' });
  assert.equal(cr.ok, true, JSON.stringify(cr));
  CREW = Number(cr.leagueId ?? cr.id ?? cr.league?.id); made.leagues.push(CREW);
  for (const k of ['a', 'b', 'c', 'd', 'e', 'house']) {
    await sql`INSERT INTO league_members (league_id, user_id) VALUES (${L}, ${U[k]}), (${CREW}, ${U[k]}) ON CONFLICT DO NOTHING`;
  }
  // ROUND 1, settled: A (Sportsvyn, linked in L) used P1 on T0; the house played Sportsvyn.
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup, score, submitted_at) VALUES
    (${R1.id}, ${U.a}, ${JSON.stringify({ qb: pick(P(1), T[0]) })}::jsonb, 20, '2081-12-13T00:00:00Z'),
    (${R1.id}, ${U.house}, ${JSON.stringify({ qb: pick(P(2), T[1]) })}::jsonb, 10, '2081-12-13T00:00:00Z')`;
  await sql`INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked) VALUES (${R1.id}, ${U.a}, ${L}, true)`;
});

after(async () => {
  await sql`DELETE FROM contest_entries WHERE contest_id = ANY(${made.contests})`;
  await sql`DELETE FROM contests WHERE id = ANY(${made.contests})`;
  await sql`DELETE FROM matches WHERE id = ANY(${made.matches})`;
  await sql`DELETE FROM league_invites WHERE league_id = ANY(${made.leagues})`;
  await sql`DELETE FROM player_leagues WHERE id = ANY(${made.leagues})`;
  await sql`DELETE FROM users WHERE id = ANY(${made.users})`;
  const [left] = await sql`
    SELECT (SELECT count(*)::int FROM contests WHERE id = ANY(${made.contests})) c,
           (SELECT count(*)::int FROM matches WHERE id = ANY(${made.matches})) m,
           (SELECT count(*)::int FROM player_leagues WHERE id = ANY(${made.leagues})) l,
           (SELECT count(*)::int FROM run_league_sixes WHERE league_id = ANY(${made.leagues}) OR contest_id = ANY(${made.contests})) s,
           (SELECT count(*)::int FROM users WHERE id = ANY(${made.users})) u`;
  assert.deepEqual(left, { c: 0, m: 0, l: 0, s: 0, u: 0 }, 'teardown removed every fixture');
});

test('pure: the contest param, the hrefs, which contest Your six shows, the Join step rule', () => {
  assert.equal(leagueParam('12'), 12); assert.equal(leagueParam(['7', '8']), 7);
  for (const bad of ['0', '-1', '1.5', 'x', '', null, undefined, '99999999999']) assert.equal(leagueParam(bad), null, String(bad));
  assert.equal(sixHref('/run/cfp', { path: '/pick', slot: 'qb', league: 4 }), '/run/cfp/pick?slot=qb&league=4');
  assert.equal(sixHref('/run/cfp'), '/run/cfp');
  assert.equal(joinHref('/run/nfl', 3), '/run/nfl/join?league=3');
  assert.equal(joinHref('/run/cfp'), '/run/cfp/join?to=sportsvyn');
  const leagues = [{ id: 1 }, { id: 2 }];
  assert.deepEqual(pickContest({ sv: true, leagues, mine: new Map(), asked: null }), { kind: 'sportsvyn', leagueId: null });
  assert.deepEqual(pickContest({ sv: true, leagues, mine: new Map([[2, {}]]), asked: 2 }), { kind: 'league', leagueId: 2 });
  assert.deepEqual(pickContest({ sv: true, leagues, mine: new Map(), asked: 1 }), { kind: 'join', leagueId: 1 });
  assert.deepEqual(pickContest({ sv: false, leagues, mine: new Map([[2, {}]]), asked: null }), { kind: 'league', leagueId: 2 });
  assert.equal(pickContest({ sv: false, leagues, mine: new Map(), asked: 9 }), null, 'a league not mine is no contest');
  assert.equal(pickContest({ sv: false, leagues, mine: new Map() }), null, 'no contest -> the hub, never an automatic one');
  // the Join step (14 Dec): one line, the same everywhere; the yes/no and its state are gone
  assert.equal(COUNTS_LINE, 'Counts on the Sportsvyn board too · earns coins');
  assert.equal(LS.isEmptySix({}), true); assert.equal(LS.isEmptySix(null), true);
  assert.equal(LS.isEmptySix({ qb: { playerId: '1' } }), false);
  const started = (t) => t === 5;
  assert.deepEqual(LS.sealedDiffs({ qb: { playerId: '1', teamId: 5 } }, { qb: { playerId: '1', teamId: 5 } }, started, ['qb']), []);
  assert.deepEqual(LS.sealedDiffs({}, { rb: { playerId: '2', teamId: 5 } }, started, ['rb']), ['rb']);
  assert.deepEqual(LS.sealedDiffs({ wr1: { playerId: '3', teamId: 6 } }, {}, started, ['wr1']), [], 'an unlocked slot may move');
});

test('NO AUTO-ADD: a Sportsvyn pick enters no league; a league six enters no Sportsvyn; the gap and MLB are today', async () => {
  LS.forgetCarry();
  // A is in the Sportsvyn contest (round 1); a round-2 Sportsvyn pick writes only contest_entries.
  const r = await saveRunPick(U.a, R2.id, 'qb', pick(P(10), T[0]), { now: NOW });
  assert.equal(r.ok, true, JSON.stringify(r));
  // ...and the crew got nothing: A never switched it on. (League L carries A's linked entry forward - A put it there.)
  assert.equal(await lrow(R2.id, U.a, CREW), null, 'no crew row');
  // B joins L with "Pick a different six": the league six is its own, and B is in the Sportsvyn contest with an
  // EMPTY six (every league entry counts there; an empty six is no entry and never a pick).
  const b = await LS.enterLeague(U.b, R2.id, L, { linked: false, now: NOW });
  assert.deepEqual(b, { ok: true, linked: false, sportsvyn: true });
  assert.deepEqual((await six(R2.id, U.b)).lineup, {}, 'an empty Sportsvyn six, no picks');
  assert.equal(await LS.inSportsvyn(U.b, R2), true);
  const bp = await saveRunPick(U.b, R2.id, 'qb', pick(P(11), T[0]), { now: NOW, leagueId: L });
  assert.equal(bp.ok, true, JSON.stringify(bp));
  assert.deepEqual((await six(R2.id, U.b)).lineup, {}, 'a league pick is not a Sportsvyn pick');
  // a league not joined refuses; a league pick with the join-first model off (the gap) refuses - never a fallback write
  assert.equal((await saveRunPick(U.e, R2.id, 'qb', pick(P(12), T[0]), { now: NOW, leagueId: L })).reason, 'not_entered');
  assert.equal((await saveRunPick(U.b, R2.id, 'rb', pick(P(13), T[1], 'RB'), { now: NOW, leagueId: L, joinFirst: false })).reason, 'not_entered');
  assert.equal(await LS.joinFirstOn('cfb', false), false, 'the gap: without 162 every path is today\'s');
  assert.equal(await LS.joinFirstOn('mlb'), false, 'the MLB Run is untouched');
  // a non-member cannot join a league's contest
  const [{ id: stranger }] = await sql`INSERT INTO users (handle, name, first_seen_context) VALUES (${`${TAG}-x`}, 'JF x', 'test') RETURNING id`;
  made.users.push(stranger);
  assert.equal((await LS.enterLeague(stranger, R2.id, L, { linked: false, now: NOW })).reason, 'not_member');
});

test('EVERY LEAGUE ENTRY COUNTS IN THE SPORTSVYN CONTEST (14 Dec): the six defaults to linked; no Sportsvyn six -> one is made and linked; Pick a different six still works', async () => {
  // C: a new league six is linked by DEFAULT (no option passed), and C - with no Sportsvyn six - gets an EMPTY one
  assert.equal(await six(R2.id, U.c), null); assert.equal(await lrow(R2.id, U.c, L), null);
  const dflt = await LS.enterLeague(U.c, R2.id, L, { now: NOW });
  assert.deepEqual(dflt, { ok: true, linked: true, sportsvyn: true });
  assert.deepEqual((await six(R2.id, U.c)).lineup, {}, 'the Sportsvyn six is made');
  assert.equal((await lrow(R2.id, U.c, L)).linked, true, 'and the league six is linked to it');
  assert.equal(await LS.inSportsvyn(U.c, R2), true);
  // the first pick in the linked league six IS the Sportsvyn pick
  const cp = await saveRunPick(U.c, R2.id, 'qb', pick(P(14), T[0]), { now: NOW, leagueId: L });
  assert.equal(cp.ok, true, JSON.stringify(cp));
  assert.equal((await six(R2.id, U.c)).lineup.qb.playerId, String(P(14)), 'the league six became the Sportsvyn six');
  await sql`UPDATE contest_entries SET lineup = '{}'::jsonb, submitted_at = NULL WHERE contest_id = ${R2.id} AND user_id = ${U.c}`;   // back to empty for the tests below
  assert.deepEqual(await LS.enterLeague(U.c, R2.id, L, { linked: false, now: NOW }), { ok: true, already: true }, 'joining twice changes nothing');
  // D: "Pick a different six" -> its own six; D is still in the Sportsvyn contest (empty six)
  const d = await LS.enterLeague(U.d, R2.id, L, { linked: false, now: NOW });
  assert.deepEqual(d, { ok: true, linked: false, sportsvyn: true });
  assert.ok(await six(R2.id, U.d)); assert.equal((await lrow(R2.id, U.d, L)).linked, false);
  // the switch back to the Sportsvyn six works with no refusal
  assert.deepEqual(await LS.setLinked(U.d, R2.id, L, true, { now: NOW }), { ok: true, linked: true });
  assert.deepEqual(await LS.setLinked(U.d, R2.id, L, false, { now: NOW }), { ok: true, linked: false });
  // a reader with NO Sportsvyn six who flips the switch gets one too (no needs_sportsvyn refusal exists any more)
  assert.equal(await six(R2.id, U.e), null);
  assert.deepEqual(await LS.enterSportsvyn(U.e, R2.id, { now: NOW }), { ok: true });
  assert.equal(await LS.inSportsvyn(U.e, R2), true);
  // a settled round takes nobody (nothing is created into a closed round)
  assert.equal((await LS.enterLeague(U.e, R1.id, L, { now: NOW })).reason, 'settled');
  assert.equal(await six(R1.id, U.e), null, 'and no Sportsvyn six appears in it');
});

test('THE EMPTY SIX IS NO ENTRY: not ranked, not live, not "has a six" on Play / featured / alerts / the morning email', async () => {
  // C and E hold empty Sportsvyn rows on round 2; A holds a real one.
  const board = await runBoard(SEASON, { sport: 'cfb', now: NOW, limit: 100 });
  const ids = board.map((r) => r.userId);
  assert.ok(ids.includes(U.a)); assert.ok(!ids.includes(U.c), 'an empty six is not a board row'); assert.ok(!ids.includes(U.e));
  const live = await cfpLive(R2, { viewerId: U.e, now: NOW });
  assert.ok(!live.rows.some((r) => r.userId === U.e || r.userId === U.c), 'not on the live round');
  assert.ok(live.rows.some((r) => r.userId === U.a));
  // ALERTS: no "n of 6 set" push for an empty six; A (1 of 6) gets one
  const unset = await unsetForRound(R2.id);
  assert.ok(unset.some((x) => x.userId === U.a)); assert.ok(!unset.some((x) => x.userId === U.e || x.userId === U.c));
  // STATUS ALERTS: an empty six owns no player, so no swap push
  const sw = await swapTargets({ sport: 'cfb', playerId: P(10), status: 'out', version: 1, now: NOW }, { gamesFor: async () => [] });
  assert.deepEqual(sw.filter((x) => x.contestId === R2.id).map((x) => x.userId), [U.a]);
  // THE MORNING EMAIL: the empty six is not "your entry locking today"
  const day = { yesterdayBoardId: null, locks: [{ id: R2.id, game_type: 'run', sport: 'cfb', locks_at: R2.locks_at }] };
  assert.equal((await loadReader(day, U.e)).locks.length, 0);
  assert.equal((await loadReader(day, U.a)).locks.length, 1);
  // PLAY: the CFP Run row reads exactly as for a reader with no row at all
  const entry = PLAY_REGISTRY.filter((e) => e.key === 'cfb-run');
  assert.equal(entry.length, 1, 'the CFP Run row');
  const [withEmpty] = await readPlayItems({ uid: U.e, now: NOW }, entry);
  const [stranger] = await readPlayItems({ uid: U.owner, now: NOW }, entry);
  assert.ok(withEmpty, 'the row renders');
  assert.deepEqual(withEmpty, stranger, 'an empty six is no six on Play');
  // FEATURED: the round is live at NOW; the empty six has no rank and is not counted in "of"
  const run = FEATURED.find((f) => f.key === 'run-cfp');
  const fe = await run.load(U.e, { now: NOW, env: process.env });
  const fa = await run.load(U.a, { now: NOW, env: process.env });
  assert.equal(fe.rank, null, 'no rank for an empty six');
  assert.ok(fa.rank != null && fa.of === live.rows.length, `A is ranked of the non-empty sixes (${JSON.stringify(fa)})`);
});

test('LINKED FOLLOWS, UNLINKED DOES NOT; unlink copies the six now and diverges after', async () => {
  // A was linked in L in round 1: round 2 carries it forward, linked. The league six IS the Sportsvyn six.
  LS.forgetCarry();
  const e = await LS.leagueEntry(U.a, R2, L);
  assert.equal(e.linked, true, 'carried forward linked');
  const sixes = async () => new Map((await LS.leagueRoundSixes(R2.id, L)).map((r) => [r.user_id, r.lineup]));
  assert.equal((await sixes()).get(U.a).qb.playerId, String(P(10)));
  // an edit to the Sportsvyn six shows in the league
  assert.equal((await saveRunPick(U.a, R2.id, 'wr1', pick(P(20), T[0], 'WR'), { now: NOW })).ok, true);
  assert.equal((await sixes()).get(U.a).wr1.playerId, String(P(20)), 'linked: the edit followed');
  // a pick made "in the league" while linked is a Sportsvyn edit
  assert.equal((await saveRunPick(U.a, R2.id, 'wr2', pick(P(21), T[1], 'WR'), { now: NOW, leagueId: L })).ok, true);
  assert.equal((await six(R2.id, U.a)).lineup.wr2.playerId, String(P(21)));
  // UNLINK: the league takes a copy of the six as it is now
  assert.deepEqual(await LS.setLinked(U.a, R2.id, L, false, { now: NOW }), { ok: true, linked: false });
  const copy = (await lrow(R2.id, U.a, L)).lineup;
  assert.deepEqual(Object.keys(copy).sort(), ['qb', 'wr1', 'wr2']);
  // and diverges: a Sportsvyn edit no longer shows; a league edit does not touch Sportsvyn
  assert.equal((await saveRunPick(U.a, R2.id, 'wr1', pick(P(22), T[1], 'WR'), { now: NOW })).ok, true);
  assert.equal((await sixes()).get(U.a).wr1.playerId, String(P(20)), 'unlinked: the Sportsvyn edit did not follow');
  assert.equal((await saveRunPick(U.a, R2.id, 'rb', pick(P(23), T[0], 'RB'), { now: NOW, leagueId: L })).ok, true);
  assert.equal((await six(R2.id, U.a)).lineup.rb, undefined, 'the league pick stayed in the league');
  // clearing in the league is the league's
  assert.equal((await clearRunPick(U.a, R2.id, 'rb', { now: NOW, leagueId: L })).ok, true);
  assert.equal((await lrow(R2.id, U.a, L)).lineup.rb, undefined);
});

test('BURN IS PER CONTEST: round-1 Sportsvyn burn is the linked league\'s history; an own six starts clean', async () => {
  // A's round 1 (Sportsvyn, linked in L) used P1: burned in Sportsvyn AND in L (the linked round counts with the
  // Sportsvyn six - the copy of the burn at the moment of unlinking).
  const sv = await usedPlayers(U.a, SEASON, { excludeContestId: R2.id, sport: 'cfb', now: NOW });
  const lg = await usedPlayers(U.a, SEASON, { excludeContestId: R2.id, sport: 'cfb', now: NOW, leagueId: L });
  assert.ok(sv.has(String(P(1)))); assert.ok(lg.has(String(P(1))), 'unlinking kept the burn history');
  assert.equal((await saveRunPick(U.a, R2.id, 'flex', pick(P(1), T[0], 'QB'), { now: NOW, leagueId: L })).reason, 'wrong_kind');
  assert.equal((await saveRunPick(U.a, R2.id, 'rb', { ...pick(P(1), T[0], 'RB') }, { now: NOW, leagueId: L })).reason, 'used');
  // B's own six in L has no history: P1 is free there, while still burned for A's Sportsvyn six
  assert.equal((await saveRunPick(U.b, R2.id, 'rb', pick(P(1), T[0], 'RB'), { now: NOW, leagueId: L })).ok, true, 'a player burned elsewhere is free in an own six');
  assert.equal((await saveRunPick(U.a, R2.id, 'rb', pick(P(1), T[0], 'RB'), { now: NOW })).reason, 'used');
  // THE BURNED LINE names this contest's list
  assert.deepEqual((await burnedList(U.b, R2, { now: NOW, leagueId: L })).map((x) => x.playerId), []);
  assert.deepEqual((await burnedList(U.a, R2, { now: NOW, leagueId: L })).map((x) => x.playerId), [String(P(1))]);
  // AFTER THE ROUND SETTLES THEY DIVERGE: Sportsvyn burned P22 (wr1), L burned P20 (its copy kept wr1 = P20)
  await sql`UPDATE contests SET settled = true WHERE id = ${R2.id}`;
  try {
    const sv2 = await usedPlayers(U.a, SEASON, { sport: 'cfb', now: NOW });
    const lg2 = await usedPlayers(U.a, SEASON, { sport: 'cfb', now: NOW, leagueId: L });
    assert.ok(sv2.has(String(P(22))) && !sv2.has(String(P(20))));
    assert.ok(lg2.has(String(P(20))) && !lg2.has(String(P(22))));
  } finally { await sql`UPDATE contests SET settled = false WHERE id = ${R2.id}`; }
});

test('LOCK PER CLUB PER CONTEST ENTRY: sealed slots copy across, cannot move, and block a relink that would move them', async () => {
  // D: a Sportsvyn six with a T2 player (T2-T3 is LIVE) and an own league six without him.
  await sql`UPDATE contest_entries SET lineup = ${JSON.stringify({ rb: pick(P(30), T[2], 'RB') })}::jsonb WHERE contest_id = ${R2.id} AND user_id = ${U.d}`;
  assert.equal((await saveRunPick(U.d, R2.id, 'qb', pick(P(31), T[3]), { now: NOW, leagueId: L })).reason, 'game_started', 'a started club is shut in every contest');
  assert.equal((await saveRunPick(U.d, R2.id, 'qb', pick(P(32), T[0]), { now: NOW, leagueId: L })).ok, true, 'a club still ahead is open');
  assert.equal((await LS.setLinked(U.d, R2.id, L, true, { now: NOW })).reason, 'game_started', 'relinking would move the sealed RB');
  // C (linked, empty) -> unlink copies; then a sealed slot in the copy cannot be cleared
  await sql`UPDATE contest_entries SET lineup = ${JSON.stringify({ rb: pick(P(33), T[2], 'RB') })}::jsonb WHERE contest_id = ${R2.id} AND user_id = ${U.c}`;
  assert.deepEqual(await LS.setLinked(U.c, R2.id, L, false, { now: NOW }), { ok: true, linked: false });
  assert.equal((await lrow(R2.id, U.c, L)).lineup.rb.playerId, String(P(33)), 'the sealed pick came across');
  assert.equal((await clearRunPick(U.c, R2.id, 'rb', { now: NOW, leagueId: L })).reason, 'game_started');
  // identical sealed slots: relink is allowed
  assert.deepEqual(await LS.setLinked(U.c, R2.id, L, true, { now: NOW }), { ok: true, linked: true });
  assert.deepEqual((await lrow(R2.id, U.c, L)).lineup, {}, 'a relinked row points at the Sportsvyn six again');
  // leaving a contest whose six has a kicked-off pick is refused; an empty one leaves
  assert.equal((await LS.leaveLeagueRound(U.c, R2.id, L, { now: NOW })).reason, 'game_started');
  assert.deepEqual(await LS.enterLeague(U.e, R2.id, CREW, { linked: true, now: NOW }), { ok: true, linked: true, sportsvyn: true });
  assert.deepEqual(await LS.leaveLeagueRound(U.e, R2.id, CREW, { now: NOW }), { ok: true });
  assert.ok((await lrow(R2.id, U.e, CREW)).left_at, 'left, not deleted (a tombstone the next round does not carry)');
});

test('BOARDS: Sportsvyn ranks Sportsvyn sixes (house too); a league ranks its own entries (never the house)', async () => {
  // THE HOUSE: a linked row written behind the app's back is still never on a league board
  await sql`INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked) VALUES (${R1.id}, ${U.house}, ${L}, true)`;
  const sv = await runBoard(SEASON, { sport: 'cfb', now: NOW, limit: 100 });
  assert.ok(sv.some((r) => r.userId === U.house && r.house), 'the house plays the Sportsvyn contest');
  assert.ok(!sv.some((r) => r.userId === U.b), 'B is only in the league');
  const lg = await runBoard(SEASON, { sport: 'cfb', now: NOW, limit: 100, leagueId: L });
  const ids = lg.map((r) => r.userId);
  assert.ok(!ids.includes(U.house), 'never the house in a league');
  assert.ok(ids.includes(U.b), 'B\'s own league six ranks in the league');
  assert.ok(ids.includes(U.a), 'A (linked in round 1, own in round 2)');
  assert.equal(lg.find((r) => r.userId === U.a).rounds.first_round.points, 20, 'round 1 scored as the linked Sportsvyn six');
  assert.ok(!ids.includes(U.e), 'E is in the Sportsvyn contest only');
  // A SIX WRITTEN THE OLD WAY (no league row) is just a Sportsvyn six; the gap's member filter still shows it
  const old = await runBoard(SEASON, { sport: 'cfb', now: NOW, limit: 100, memberIds: [U.a, U.b] });
  assert.deepEqual(old.map((r) => r.userId), [U.a], 'the legacy member filter reads Sportsvyn sixes only, as before');
  assert.equal(old[0].rounds.first_round.points, 20);
  // the live league board reads the league sixes too
  const live = await runLive(SEASON, { sport: 'cfb', now: NOW, leagueId: L, memberIds: [U.a, U.b] });
  assert.ok(!live.rows.some((r) => r.userId === U.house));
  // the joinedAt filter is a backstop only: rounds before a join are still dropped for that member
  const joinedAt = new Map([[Number(U.a), '2081-12-18T00:00:00Z']]);
  const late = await runBoard(SEASON, { sport: 'cfb', now: NOW, limit: 100, leagueId: L, joinedAt });
  assert.equal(late.find((r) => r.userId === U.a).rounds.first_round, null, 'joinedAt still drops a round locked before the join');
  await sql`DELETE FROM run_league_sixes WHERE contest_id = ${R1.id} AND user_id = ${U.house}`;
});

test('ROUND-SETTLE PUSH: an empty six is never placed (settle leaves it unscored)', async () => {
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup) VALUES (${R1.id}, ${U.e}, '{}'::jsonb) ON CONFLICT DO NOTHING`;
  const rows = await roundSettleAlerts(R1.id);
  assert.ok(rows.length >= 1, 'the round pushes');
  assert.ok(!rows.some((x) => x.userId === U.e), 'no push for an empty six');
  assert.ok(rows.some((x) => x.userId === U.a));
});

test('INVITE ACCEPT lands on the Run join step - a league, a crew, a code, a link, an in-app invite; nothing is entered', async () => {
  // PURE: where a join lands
  assert.equal(joinedHref(5, [{ game_type: 'run', sport: 'cfb' }], {}), '/run/cfp/join?league=5', 'a Run league');
  assert.equal(joinedHref(6, [], { RUN_CFP: 'on' }, { crew: true }), '/run/cfp/join?league=6', 'a crew, while the CFP Run is on');
  assert.equal(joinedHref(6, [], { RUN_NFL: 'on' }, { crew: true }), '/run/nfl/join?league=6', 'else the NFL Run');
  assert.equal(joinedHref(6, [], {}, { crew: true }), null, 'no football Run on: the crew home, as before');
  assert.equal(joinedHref(7, [], { RUN_CFP: 'on' }), null, 'a plain league with no Run is unchanged');
  assert.equal(isCrewLeague('crew'), true); assert.equal(isCrewLeague(null, [{ game_type: 'daily' }]), true);
  assert.equal(isCrewLeague('league', [{ game_type: 'daily' }]), false); assert.equal(isCrewLeague(null, []), false);
  // DB: a crew and a Run league, joined by code and by link
  const crew = await createLeague(U.owner, `JF crew2 ${process.pid}`, null, { scope: 'crew' });
  made.leagues.push(Number(crew.leagueId));
  const mk = async (k) => { const [u] = await sql`INSERT INTO users (handle, name, first_seen_context) VALUES (${`${TAG}-${k}`}, ${`JF ${k}`}, 'test') RETURNING id`; made.users.push(u.id); return u.id; };
  const j1 = await mk('inv1'); const j2 = await mk('inv2'); const j3 = await mk('inv3');
  const viaCode = await joinByInvite(j1, crew.joinCode);
  assert.equal(viaCode.ok, true, JSON.stringify(viaCode));
  assert.equal(viaCode.landHref, `/run/cfp/join?league=${crew.leagueId}`, 'a crew code lands on the join step');
  const [{ invite_token: tok, join_code: code }] = await sql`SELECT invite_token, join_code FROM player_leagues WHERE id = ${L}`;
  const viaLink = await joinByInvite(j2, tok);
  assert.equal(viaLink.landHref, `/run/cfp/join?league=${L}`, 'a Run league link lands on the join step');
  assert.ok(code);
  // the in-app run_back invite (JOIN on the card)
  await sql`INSERT INTO league_invites (league_id, user_id, kind, status, invited_by, game_type, sport, expires_at)
            VALUES (${L}, ${j3}, 'run_back', 'sent', ${U.owner}, 'run', 'cfb', now() + interval '1 day')`;
  const [{ id: invId }] = await sql`SELECT id FROM league_invites WHERE league_id = ${L} AND user_id = ${j3}`;
  const ans = await answerInvite(j3, invId, 'join');
  assert.equal(ans.ok, true, JSON.stringify(ans));
  assert.equal(ans.href, `/run/cfp/join?league=${L}`, 'an in-app Run invite lands on the join step');
  // joining entered nobody anywhere
  const rows = await sql`SELECT count(*)::int AS n FROM run_league_sixes WHERE user_id = ANY(${[j1, j2, j3]})`;
  assert.equal(rows[0].n, 0, 'a join is not an entry');
  assert.equal((await sql`SELECT count(*)::int AS n FROM contest_entries WHERE user_id = ANY(${[j1, j2, j3]})`)[0].n, 0);
  await sql`DELETE FROM league_invites WHERE league_id = ${L} AND user_id = ${j3}`;
});

test('THE LEAGUE BOARD LINE: a member with no six this round (the creator too) gets "Add your six"; others are not listed', async () => {
  // PURE
  assert.equal(NOT_IN_ROUND_LINE, 'You’re not in this round · Add your six ›');
  assert.equal(notInRoundHref('/run/cfp', { on: true, leagueId: 4, open: true }), '/run/cfp/join?league=4', 'not entered');
  assert.equal(notInRoundHref('/run/cfp', { on: true, leagueId: 4, open: true, entry: { filled: 0 } }), '/run/cfp/join?league=4', 'entered, empty six');
  assert.equal(notInRoundHref('/run/cfp', { on: true, leagueId: 4, open: true, entry: { filled: 2 } }), null, 'has a six');
  assert.equal(notInRoundHref('/run/cfp', { on: true, leagueId: null, open: true }), null, 'never on the Sportsvyn board');
  assert.equal(notInRoundHref('/run/cfp', { on: true, leagueId: 4, open: false }), null, 'not once the round is shut');
  assert.equal(notInRoundHref('/run/cfp', { on: false, leagueId: 4, open: true }), null, 'the gap: today');
  // DB: the round takes entries at NOW (T0-T1 still ahead); the creator of L has no league entry -> the line
  assert.equal(await LS.roundJoinable(R2.id, { now: NOW }), true);
  assert.equal(await LS.roundJoinable(R1.id, { now: NOW }), false, 'a settled round');
  const mine = await LS.myLeagueEntries(U.owner, R2);
  assert.equal(notInRoundHref('/run/cfp', { on: true, leagueId: L, open: true, entry: mine.get(L) }), `/run/cfp/join?league=${L}`, 'the creator is not auto-entered');
  const a = await LS.myLeagueEntries(U.a, R2);
  assert.equal(notInRoundHref('/run/cfp', { on: true, leagueId: L, open: true, entry: a.get(L) }), null, 'A has a six there');
  // the board lists only sixes: the creator is not a row
  const board = await runBoard(SEASON, { sport: 'cfb', now: NOW, limit: 100, leagueId: L });
  assert.ok(!board.some((r) => r.userId === U.owner), 'a member with no six is not listed');
  // the page renders the line from these pieces
  const page = readFileSync(path.join(REPO, 'app/run/cfp/board/page.js'), 'utf8');
  assert.match(page, /notInRoundHref\(sc\.base, \{ on: true, leagueId: picked\.id/);
  assert.match(page, /joinFirst=\{jfOn\}/, 'the board footnote says one six per contest');
  assert.match(page, /data-not-in-round=\{picked\.id\}>\{NOT_IN_ROUND_LINE\}/);
});

test('CARRY FORWARD: a left contest is not carried; leaving a league drops its sixes; a league delete cascades them', async () => {
  // a next round: E left the crew in round 2, so round 3 does not bring it back; A's own six in L carries (empty)
  const [r3] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, settled, meta)
    VALUES ('run', 'cfb', ${SEASON}, 3, '[]'::jsonb, '2081-12-25T00:00:00Z', '2081-12-28T00:00:00Z', '2082-01-30T00:00:00Z', false,
            ${JSON.stringify({ round: 'semifinal', roundIndex: 3, matchIds: [] })}::jsonb)
    RETURNING id, sport, season_year, week, board, meta, opens_at, settled`;
  made.contests.push(r3.id);
  const n = await LS.carryForward(r3);
  assert.ok(n >= 3, `carried ${n}`);
  assert.equal(await lrow(r3.id, U.e, CREW), null, 'a left contest stays left');
  const a = await lrow(r3.id, U.a, L);
  assert.equal(a.linked, false); assert.deepEqual(a.lineup, {}, 'an own six starts the round empty');
  assert.equal((await lrow(r3.id, U.c, L)).linked, true, 'linked stays linked');
  assert.equal(await LS.carryForward(r3), 0, 'idempotent');
  // a member LEAVES the league: their sixes in it go (every round), their Sportsvyn six stays
  assert.ok((await sql`SELECT count(*)::int AS n FROM run_league_sixes WHERE league_id = ${L} AND user_id = ${U.b}`)[0].n >= 1);
  assert.deepEqual(await leaveLeague(U.b, L), { ok: true });
  assert.equal((await sql`SELECT count(*)::int AS n FROM run_league_sixes WHERE league_id = ${L} AND user_id = ${U.b}`)[0].n, 0, 'leaving takes the league sixes');
  assert.ok(await six(R2.id, U.a), 'nobody else\'s six moved');
  // the league goes (the owner's Delete): its sixes go with it
  const before = (await sql`SELECT count(*)::int AS n FROM run_league_sixes WHERE league_id = ${CREW}`)[0].n;
  assert.ok(before >= 1);
  await sql`DELETE FROM player_leagues WHERE id = ${CREW}`;
  assert.equal((await sql`SELECT count(*)::int AS n FROM run_league_sixes WHERE league_id = ${CREW}`)[0].n, 0, 'ON DELETE CASCADE');
});
