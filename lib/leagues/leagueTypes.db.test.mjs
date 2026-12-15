// lib/leagues/leagueTypes.db.test.mjs - LEAGUE vs CREW, part 2, on the real tables (DEV).
//
// create both kinds; switch both ways (a non-owner cannot); RUN IT BACK makes a NEW league with run_back_of
// and one invite per other member and ADDS NOBODY until a member taps JOIN, which adds exactly that member;
// "Not this time" hides it; past the lock an invite is expired and hidden; a crew's tab ranks only entrants
// and "N of M playing" is right; a nudge is once per member per day; and the real driver's missing-table /
// missing-column errors classify as a schema gap (the pre-158 path).
//
// Fixture: sentinel users (@example.invalid), leagues, one settled Run contest in season 2083 with entries -
// all removed and asserted gone in after().
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const core = await import('./core.js');
const { sql } = await import('../db.js');
const { setLeagueScope, leagueForOwnerSettings, setLeagueMaxMembers } = await import('./scopeSwitch.js');
const inv = await import('./leagueInvites.js');
const { crewGames, crewTab } = await import('./crewBoard.js');
const { isSchemaGap } = await import('./schemaGap.js');

const NS = `leaguetypes-${process.pid}-${Date.now()}`;
const LOCK = '2099-01-09T18:00:00.000Z';
const AFTER_LOCK = new Date('2099-01-10T00:00:00Z');
let owner; let m1; let m2; let m3; let outsider; let contestId;
const leagueIds = [];

const OPEN_NFL = [{ key: 'run:nfl', game: 'run', sport: 'nfl', name: 'The Run · NFL', version: 'NFL playoffs', href: '/run/nfl', lockAt: LOCK, season: 2083, contestId: null }];
const memberIds = async (id) => (await core.leagueMemberIds(id)).map(Number).sort((a, b) => a - b);
const scopeOf = async (id) => (await sql`SELECT scope FROM player_leagues WHERE id = ${id}`)[0].scope;

before(async () => {
  const mk = async (k) => (await sql`INSERT INTO users (email) VALUES (${`${NS}-${k}@example.invalid`}) RETURNING id`)[0];
  owner = await mk('owner'); m1 = await mk('m1'); m2 = await mk('m2'); m3 = await mk('m3'); outsider = await mk('out');
  // A RUN KILLED MID-FILE skips after(), and its sentinel contest then blocks every later run on idx_contests_week
  // (ci branch, 8 Dec: a CI run cancelled by a newer push on the same PR). Season 2083 run/nfl is this file's alone.
  const stale = await sql`SELECT id FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = 2083 AND week = 1`;
  for (const { id } of stale) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${id}`;
    await sql`DELETE FROM contests WHERE id = ${id}`;
  }
  [{ id: contestId }] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, settled, meta)
    VALUES ('run', 'nfl', 2083, 1, '[]'::jsonb, '2083-01-01T00:00:00Z', '2083-01-02T00:00:00Z', '2083-01-20T00:00:00Z', true, '{}'::jsonb)
    RETURNING id`;
});

after(async () => {
  if (contestId) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${contestId}`;
    await sql`DELETE FROM contests WHERE id = ${contestId}`;
  }
  if (leagueIds.length) {
    await sql`DELETE FROM league_invites WHERE league_id = ANY(${leagueIds})`;
    await sql`DELETE FROM league_events WHERE league_id = ANY(${leagueIds})`;
    await sql`DELETE FROM league_members WHERE league_id = ANY(${leagueIds})`;
    await sql`DELETE FROM player_league_games WHERE league_id = ANY(${leagueIds})`;
    await sql`UPDATE player_leagues SET run_back_of = NULL WHERE id = ANY(${leagueIds})`;
    await sql`DELETE FROM player_leagues WHERE id = ANY(${leagueIds})`;
  }
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM player_leagues WHERE id = ANY(${leagueIds.length ? leagueIds : [-1]}))
         + (SELECT count(*) FROM contests WHERE id = ${contestId ?? -1}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

const track = (r) => { assert.equal(r.ok, true, r.reason); leagueIds.push(r.leagueId); return r; };

// ---- create: both kinds ----------------------------------------------------

test('createLeague writes scope: league by default, crew when asked, anything else refused', async () => {
  const settings = { games: ['daily'], span: 'season', scoring: 'rank', format: 'table', maxMembers: 12, lateJoins: true };
  const opts = { anchors: { nfl: { season: 1999, week: 97, at: '1999-01-01T00:00:00Z' } }, survivor: false };
  const plain = track(await core.createLeague(owner.id, `Plain ${NS}`.slice(0, 40), settings, opts));
  const crew = track(await core.createLeague(owner.id, `Crew ${NS}`.slice(0, 40), settings, { ...opts, scope: 'crew' }));
  assert.equal(await scopeOf(plain.leagueId), 'league');
  assert.equal(await scopeOf(crew.leagueId), 'crew');
  const bad = await core.createLeague(owner.id, `Bad ${NS}`.slice(0, 40), settings, { ...opts, scope: 'everyone' });
  assert.equal(bad.ok, false);
});

test('the Run board sheet path: createRunLeague writes league by default and crew when asked', async () => {
  const one = track(await core.createRunLeague(owner.id, `RunOne ${NS}`.slice(0, 40), { sport: 'cfb', season: 2083 }));
  const crew = track(await core.createRunLeague(owner.id, `RunCrew ${NS}`.slice(0, 40), { sport: 'nfl', season: 2083 }, { scope: 'crew' }));
  assert.equal(await scopeOf(one.leagueId), 'league');
  assert.equal(await scopeOf(crew.leagueId), 'crew');
  assert.equal((await core.myLeagues(owner.id)).find((l) => l.id === crew.leagueId).scope, 'crew');
});

// ---- switch ----------------------------------------------------------------

test('the owner switches both ways and the league\'s own games are untouched; a non-owner cannot', async () => {
  const lg = track(await core.createRunLeague(owner.id, `Switch ${NS}`.slice(0, 40), { sport: 'cfb', season: 2083 }));
  await core.joinLeague(m1.id, lg.joinCode);
  const games = async () => (await sql`SELECT game_type, sport FROM player_league_games WHERE league_id = ${lg.leagueId}`).map((g) => `${g.game_type}:${g.sport}`);
  assert.deepEqual(await games(), ['run:cfb']);

  assert.deepEqual(await setLeagueScope(owner.id, lg.leagueId, 'crew'), { ok: true, scope: 'crew' });
  assert.equal(await scopeOf(lg.leagueId), 'crew');
  assert.deepEqual(await games(), ['run:cfb'], 'player_league_games is not touched by the switch');
  assert.deepEqual(await setLeagueScope(owner.id, lg.leagueId, 'league'), { ok: true, scope: 'league' });
  assert.equal(await scopeOf(lg.leagueId), 'league');
  assert.deepEqual(await games(), ['run:cfb']);

  for (const who of [m1, outsider]) {
    const r = await setLeagueScope(who.id, lg.leagueId, 'crew');
    assert.equal(r.ok, false, 'a non-owner is refused');
    assert.equal(r.code, 'not_owner');
  }
  assert.equal(await scopeOf(lg.leagueId), 'league', 'and nothing changed');
  assert.equal((await setLeagueScope(owner.id, lg.leagueId, 'everyone')).ok, false);
  assert.equal((await setLeagueScope(owner.id, 99999999, 'crew')).code, 'not_owner', 'no such league reads exactly like not yours');
});

test('the settings read is the owner\'s alone: a member, a stranger and a missing id all get null (the page 404s)', async () => {
  const lg = track(await core.createRunLeague(owner.id, `Settings ${NS}`.slice(0, 40), { sport: 'cfb', season: 2083 }));
  await core.joinLeague(m1.id, lg.joinCode);
  const mine = await leagueForOwnerSettings(owner.id, lg.leagueId);
  assert.equal(mine.id, lg.leagueId);
  assert.equal(mine.members.length, 2);
  assert.equal(await leagueForOwnerSettings(m1.id, lg.leagueId), null);
  assert.equal(await leagueForOwnerSettings(outsider.id, lg.leagueId), null);
  assert.equal(await leagueForOwnerSettings(owner.id, 99999999), null);
  assert.equal(await leagueForOwnerSettings(null, lg.leagueId), null);
});

test('MAX MEMBERS: a Run league starts at 100; the owner sets 2-100, never below the members in; nobody else can', async () => {
  const lg = track(await core.createRunLeague(owner.id, `Size ${NS}`.slice(0, 40), { sport: 'cfb', season: 2083 }));
  const cap = async () => Number((await sql`SELECT max_members FROM player_leagues WHERE id = ${lg.leagueId}`)[0].max_members);
  assert.equal(await cap(), 100, 'a pick-your-own league defaults to 100');
  await core.joinLeague(m1.id, lg.joinCode);
  await core.joinLeague(m2.id, lg.joinCode);
  assert.deepEqual(await setLeagueMaxMembers(owner.id, lg.leagueId, 40), { ok: true, maxMembers: 40 });
  assert.equal(await cap(), 40);
  assert.equal((await setLeagueMaxMembers(owner.id, lg.leagueId, 2)).code, 'below_members', 'three are in');
  assert.equal((await setLeagueMaxMembers(owner.id, lg.leagueId, 101)).code, 'bad_members');
  assert.equal((await setLeagueMaxMembers(owner.id, lg.leagueId, 1)).code, 'bad_members');
  assert.equal((await setLeagueMaxMembers(m1.id, lg.leagueId, 90)).code, 'not_owner');
  assert.equal(await cap(), 40, 'refusals change nothing');
  assert.deepEqual(await setLeagueMaxMembers(owner.id, lg.leagueId, 3), { ok: true, maxMembers: 3 }, 'exactly the members in is allowed');
});

// ---- run it back -----------------------------------------------------------

let old; let back;
test('RUN IT BACK makes a NEW league (same name, target game, scope league, run_back_of, same owner), invites every other member and ADDS NOBODY', async () => {
  old = track(await core.createRunLeague(owner.id, `Keeper ${NS}`.slice(0, 40), { sport: 'cfb', season: 2083 }));
  for (const u of [m1, m2, m3]) assert.equal((await core.joinLeague(u.id, old.joinCode)).ok, true);
  const before = await sql`SELECT scope, name, owner_id FROM player_leagues WHERE id = ${old.leagueId}`;

  // the owner's card: another game is open that the league is not in
  const detail = await core.leagueDetail(old.leagueId, owner.id);
  const offer = await inv.runBackOffer(owner.id, detail, { open: OPEN_NFL, scope: 'league' });
  assert.equal(offer.target.key, 'run:nfl');
  assert.equal(offer.others, 3);
  // not offered to a member, nor to a crew
  assert.equal(await inv.runBackOffer(m1.id, detail, { open: OPEN_NFL }), null);
  assert.equal(await inv.runBackOffer(owner.id, detail, { open: OPEN_NFL, scope: 'crew' }), null);
  // nor into a game the league already plays
  assert.equal(await inv.runBackOffer(owner.id, detail, { open: [{ ...OPEN_NFL[0], key: 'run:cfb', sport: 'cfb' }] }), null);

  const res = await inv.runItBack(owner.id, old.leagueId, 'run:nfl', { open: OPEN_NFL });
  back = track(res);
  assert.equal(res.invites, 3);

  const [nl] = await sql`SELECT name, owner_id, run_back_of, start_season FROM player_leagues WHERE id = ${back.leagueId}`;
  assert.equal(nl.name, before[0].name, 'same name');
  assert.equal(nl.owner_id, owner.id, 'same owner');
  assert.equal(nl.run_back_of, old.leagueId);
  assert.equal(nl.start_season, 2083);
  assert.equal(await scopeOf(back.leagueId), 'league');
  assert.deepEqual((await sql`SELECT game_type, sport FROM player_league_games WHERE league_id = ${back.leagueId}`).map((g) => `${g.game_type}:${g.sport}`), ['run:nfl']);
  assert.deepEqual(await memberIds(back.leagueId), [owner.id], 'nobody is added');
  const rows = await sql`SELECT user_id, kind, status, invited_by, game_type, sport, expires_at FROM league_invites WHERE league_id = ${back.leagueId} ORDER BY user_id`;
  assert.deepEqual(rows.map((r) => r.user_id), [m1.id, m2.id, m3.id].sort((a, b) => a - b));
  assert.ok(rows.every((r) => r.kind === 'run_back' && r.status === 'sent' && r.invited_by === owner.id && r.game_type === 'run' && r.sport === 'nfl'));
  assert.equal(new Date(rows[0].expires_at).toISOString(), LOCK, 'the invite lives until the game locks');

  // THE OLD LEAGUE IS UNTOUCHED
  const after = await sql`SELECT scope, name, owner_id FROM player_leagues WHERE id = ${old.leagueId}`;
  assert.deepEqual(after, before);
  assert.deepEqual(await memberIds(old.leagueId), [owner.id, m1.id, m2.id, m3.id].sort((a, b) => a - b));

  // once run back to NFL, the card does not offer NFL again, and a second run-back is refused
  assert.equal(await inv.runBackOffer(owner.id, detail, { open: OPEN_NFL }), null);
  assert.equal((await inv.runItBack(owner.id, old.leagueId, 'run:nfl', { open: OPEN_NFL })).code, 'not_open');
});

test('only the owner may run it back; a game that is not open is refused', async () => {
  const lg = track(await core.createRunLeague(owner.id, `Guard ${NS}`.slice(0, 40), { sport: 'cfb', season: 2083 }));
  await core.joinLeague(m1.id, lg.joinCode);
  assert.equal((await inv.runItBack(m1.id, lg.leagueId, 'run:nfl', { open: OPEN_NFL })).code, 'not_owner');
  assert.equal((await inv.runItBack(owner.id, lg.leagueId, 'run:nfl', { open: [] })).code, 'not_open');
  assert.equal((await sql`SELECT count(*)::int AS n FROM player_leagues WHERE run_back_of = ${lg.leagueId}`)[0].n, 0, 'no league was made');
});

test('the member\'s card: "<owner> started the <game> version. X of N ... are in", on Play and on the OLD league\'s page', async () => {
  const cards = await inv.invitesFor(m1.id, { now: new Date('2099-01-05T00:00:00Z') });
  assert.equal(cards.length, 1);
  const [c] = cards;
  assert.equal(c.kind, 'run_back');
  assert.equal(c.gameName, 'The Run · NFL');
  assert.match(c.headline, /IS RUNNING IT BACK$/);
  assert.match(c.body, /started the NFL playoffs version\. 1 of 4 from the CFP league are in\. Picks lock Fri Jan 9/);
  assert.equal((await inv.invitesFor(m1.id, { oldLeagueId: old.leagueId, now: new Date('2099-01-05T00:00:00Z') })).length, 1);
  assert.equal((await inv.invitesFor(m1.id, { oldLeagueId: back.leagueId, now: new Date('2099-01-05T00:00:00Z') })).length, 0, 'another league\'s page shows nothing');
  assert.deepEqual(await inv.invitesFor(outsider.id, { now: new Date('2099-01-05T00:00:00Z') }), [], 'only the invited member sees it');
});

test('JOIN adds exactly that member and marks the invite joined; the others are not added', async () => {
  const NOW = new Date('2099-01-05T00:00:00Z');
  const [card] = await inv.invitesFor(m1.id, { now: NOW });
  const res = await inv.answerInvite(m1.id, card.id, 'join', { now: NOW });
  assert.equal(res.ok, true);
  assert.equal(res.status, 'joined');
  assert.equal(res.leagueId, back.leagueId);
  // JOIN-FIRST (Part B): a football Run invite lands on the join step, never straight on the board
  assert.equal(res.href, `/run/nfl/join?league=${back.leagueId}`);
  assert.deepEqual(await memberIds(back.leagueId), [owner.id, m1.id].sort((a, b) => a - b), 'exactly m1 joined');
  assert.deepEqual(await inv.invitesFor(m1.id, { now: NOW }), []);
  // the card for the others now counts m1: 2 of 4
  const [c2] = await inv.invitesFor(m2.id, { now: NOW });
  assert.match(c2.body, /2 of 4 from the CFP league are in/);
  // an invite is answered once; someone else's invite id answers nothing
  assert.equal((await inv.answerInvite(m1.id, card.id, 'join', { now: NOW })).ok, false);
  assert.equal((await inv.answerInvite(outsider.id, c2.id, 'join', { now: NOW })).ok, false);
  assert.deepEqual(await memberIds(back.leagueId), [owner.id, m1.id].sort((a, b) => a - b));
});

test('"Not this time" hides the card and adds nobody', async () => {
  const NOW = new Date('2099-01-05T00:00:00Z');
  const [card] = await inv.invitesFor(m2.id, { now: NOW });
  assert.deepEqual(await inv.answerInvite(m2.id, card.id, 'decline', { now: NOW }), { ok: true, status: 'declined' });
  assert.deepEqual(await inv.invitesFor(m2.id, { now: NOW }), []);
  assert.deepEqual(await memberIds(back.leagueId), [owner.id, m1.id].sort((a, b) => a - b));
  assert.equal((await sql`SELECT status FROM league_invites WHERE id = ${card.id}`)[0].status, 'declined');
});

test('an invite past the lock is expired: hidden, JOIN refused, nobody added', async () => {
  assert.deepEqual(await inv.invitesFor(m3.id, { now: AFTER_LOCK }), [], 'filtered by expires_at at read time');
  const [{ id }] = await sql`SELECT id FROM league_invites WHERE league_id = ${back.leagueId} AND user_id = ${m3.id}`;
  const res = await inv.answerInvite(m3.id, id, 'join', { now: AFTER_LOCK });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'expired');
  assert.deepEqual(await memberIds(back.leagueId), [owner.id, m1.id].sort((a, b) => a - b));
  assert.equal((await sql`SELECT status FROM league_invites WHERE id = ${id}`)[0].status, 'expired', 'written lazily on the answer');
  assert.equal(inv.inviteLive({ status: 'sent', expires_at: LOCK }, AFTER_LOCK), false);
  assert.equal(inv.inviteLive({ status: 'sent', expires_at: LOCK }, new Date('2099-01-05T00:00:00Z')), true);
});

test('JOIN goes through the join guards: a removed member stays out', async () => {
  // a fresh run-back with m3, who is then removed from the new league before tapping
  const lg = track(await core.createRunLeague(owner.id, `Removed ${NOW_NS()}`.slice(0, 40), { sport: 'cfb', season: 2083 }));
  await core.joinLeague(m3.id, lg.joinCode);
  const rb = track(await inv.runItBack(owner.id, lg.leagueId, 'run:nfl', { open: OPEN_NFL }));
  await sql`INSERT INTO league_removals (league_id, user_id) VALUES (${rb.leagueId}, ${m3.id}) ON CONFLICT DO NOTHING`;
  const [card] = await inv.invitesFor(m3.id, { oldLeagueId: lg.leagueId, now: new Date('2099-01-05T00:00:00Z') });
  const res = await inv.answerInvite(m3.id, card.id, 'join', { now: new Date('2099-01-05T00:00:00Z') });
  assert.equal(res.ok, false);
  assert.deepEqual(await memberIds(rb.leagueId), [owner.id]);
  await sql`DELETE FROM league_removals WHERE league_id = ${rb.leagueId}`;
});
function NOW_NS() { return NS.slice(-12); }

// ---- crew: tabs and nudge --------------------------------------------------

let crew;
test('a crew\'s switcher and tab: only entrants are rows, "N of M playing" is right, entrants outside the crew are ignored', async () => {
  crew = track(await core.createRunLeague(owner.id, `Silva ${NS}`.slice(0, 40), { sport: 'cfb', season: 2083 }, { scope: 'crew' }));
  for (const u of [m1, m2]) await core.joinLeague(u.id, crew.joinCode);
  await sql`
    INSERT INTO contest_entries (contest_id, user_id, lineup, score, base_score, meta) VALUES
      (${contestId}, ${owner.id}, '{}'::jsonb, 50, 50, '{}'::jsonb),
      (${contestId}, ${m1.id}, '{}'::jsonb, 70.5, 70.5, '{}'::jsonb),
      (${contestId}, ${outsider.id}, '{}'::jsonb, 999, 999, '{}'::jsonb)`;
  const ids = await memberIds(crew.leagueId);
  const games = await crewGames(ids, { open: [] });
  const nfl = games.find((g) => g.tab === 'run-nfl');
  assert.ok(nfl, 'a game the crew has entries in is on the switcher');
  assert.equal(nfl.entries, 2, 'the outsider\'s entry is not the crew\'s');
  assert.equal(games.some((g) => g.tab === 'run-cfb'), false, 'a game nobody played is not on the switcher');
  // an open game with no entries yet is on it too
  assert.equal((await crewGames(ids, { open: [{ game: 'run', sport: 'cfb', lockAt: LOCK }] })).some((g) => g.tab === 'run-cfb' && g.open), true);

  const league = await core.leagueDetail(crew.leagueId, owner.id);
  const members = league.members.map((m) => ({ userId: Number(m.user_id), handle: m.handle }));
  const tab = await crewTab(league, members, { game: 'run', sport: 'nfl' });
  assert.deepEqual(tab.rows.map((r) => [r.rank, r.userId, r.total]), [[1, m1.id, 70.5], [2, owner.id, 50]]);
  assert.equal(tab.playing, 2);
  assert.equal(tab.of, 3);
  assert.deepEqual(tab.missing.map((m) => m.userId), [m2.id]);
  assert.equal(tab.lastLabel, 'RD 1');
});

test('NUDGE: one in-app nudge per non-entrant member; a second inside 24h is a no-op; after 24h it updates the row', async () => {
  const entrants = [owner.id, m1.id];
  const first = await inv.nudgeMembers(owner.id, crew.leagueId, { game: 'run', sport: 'nfl', entrantIds: entrants, lockAt: LOCK, now: new Date('2099-01-03T10:00:00Z') });
  assert.deepEqual(first, { ok: true, sent: 1, skipped: 0 });
  const second = await inv.nudgeMembers(m1.id, crew.leagueId, { game: 'run', sport: 'nfl', entrantIds: entrants, lockAt: LOCK, now: new Date('2099-01-03T20:00:00Z') });
  assert.deepEqual(second, { ok: true, sent: 0, skipped: 1 }, 'any member may nudge, and the same day it does nothing');
  assert.equal((await sql`SELECT count(*)::int AS n FROM league_invites WHERE league_id = ${crew.leagueId} AND kind = 'nudge'`)[0].n, 1);
  const [card] = await inv.invitesFor(m2.id, { now: new Date('2099-01-04T00:00:00Z') });
  assert.equal(card.kind, 'nudge');
  assert.equal(card.href, '/run/nfl', 'a nudge points at the game, not a new league');
  assert.match(card.body, /^@.*nudged you|^A member nudged you/);
  assert.deepEqual((await inv.invitesFor(m1.id, { now: new Date('2099-01-04T00:00:00Z') })).filter((c) => c.kind === 'nudge'), [], 'entrants are not nudged');
  const third = await inv.nudgeMembers(owner.id, crew.leagueId, { game: 'run', sport: 'nfl', entrantIds: entrants, lockAt: LOCK, now: new Date('2099-01-04T11:00:00Z') });
  assert.deepEqual(third, { ok: true, sent: 1, skipped: 0 }, 'after 24h the row is updated, not duplicated');
  assert.equal((await sql`SELECT count(*)::int AS n FROM league_invites WHERE league_id = ${crew.leagueId} AND kind = 'nudge'`)[0].n, 1);
});

test('only a crew\'s own members can nudge, and only a crew', async () => {
  const r1 = await inv.nudgeMembers(outsider.id, crew.leagueId, { game: 'run', sport: 'nfl', entrantIds: [], lockAt: LOCK });
  assert.equal(r1.ok, false);
  const lg = track(await core.createRunLeague(owner.id, `NotCrew ${NS}`.slice(0, 40), { sport: 'cfb', season: 2083 }));
  const r2 = await inv.nudgeMembers(owner.id, lg.leagueId, { game: 'run', sport: 'nfl', entrantIds: [], lockAt: LOCK });
  assert.equal(r2.ok, false);
});

test('nudgeTargets is pure: skips the nudger, entrants and anyone nudged inside the window', () => {
  const now = new Date('2099-01-03T12:00:00Z');
  const t = inv.nudgeTargets({
    memberIds: [1, 2, 3, 4, 5], entrantIds: [2], actorId: 1, now,
    lastNudged: new Map([[3, '2099-01-03T00:00:00Z'], [4, '2099-01-01T00:00:00Z']]),
  });
  assert.deepEqual(t, { send: [4, 5], skipped: [3] });
});

// ---- before 158 ------------------------------------------------------------

test('PRE-158: the real driver\'s missing-table and missing-column errors are schema gaps', async () => {
  const table = await sql`SELECT 1 FROM league_invites_missing_x`.catch((e) => e);
  assert.equal(isSchemaGap(table), true, `missing table: ${table?.code} ${table?.message}`);
  const col = await sql`SELECT run_back_of_missing FROM player_leagues LIMIT 1`.catch((e) => e);
  assert.equal(isSchemaGap(col), true, `missing column: ${col?.code} ${col?.message}`);
  const bug = await sql`SELECT not_a_real_column FROM player_leagues LIMIT 1`.catch((e) => e);
  assert.equal(isSchemaGap(bug), false, 'a column bug in a query is not a gap');
  const other = await sql`SELECT 1/0`.catch((e) => e);
  assert.equal(isSchemaGap(other), false, 'a real error is not a gap');
});
