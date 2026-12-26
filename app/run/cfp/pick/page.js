/**
 * /run/cfp/pick?slot=<a slot of the sport's six: cfb wr2, nfl te> - screen 2, pick a player.
 *
 * The rows are decided HERE, on the server, by lib/run/cfpView.js pickRows
 * (the engine's refuseReason + status canAdd); the client picker only filters
 * them. Same gate as every /run/cfp page.
 */

import Link from 'next/link';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { runView } from '@/lib/run/entry';
import { roundMatches, roundGames } from '@/lib/run/pool';
import { pickRows, lineupOfView, addLabel, slotTakes, CFP_SPORT } from '@/lib/run/cfpView';
import { runSport } from '@/lib/run/sports';
import { screenOf } from '@/lib/run/footballScreens';
import { dateTimeLabel, dateLabel } from '@/lib/time/display';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpPicker from '@/components/run/cfp/CfpPicker';
import { cfpBracketSeeds, cfbOffPool } from '@/lib/run/cfpBracketPool';
import { roundName, offClubs } from '@/lib/run/cfpBracket';
import { cfpGate } from '../gate';
import { runContests } from '../contests';
import { sixHref } from '@/lib/run/contestView';
import '../cfp.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Pick a player · The Run · CFP - Sportsvyn' };

export default async function CfpPickPage({ searchParams, sport = CFP_SPORT }) {
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const spec = runSport(sport);
  const slot = spec.slots.includes(String(q.slot)) ? String(q.slot) : null;
  const g = await cfpGate(`${sc.base}/pick${slot ? `?slot=${slot}` : ''}`, { sport });
  const now = new Date();
  const contest = g.contest;
  // JOIN-FIRST: ?league= picks for that league's six (a league not joined, or no contest at all, falls back to the
  // reader's default contest; the save action refuses a contest they are not in).
  const jf = await runContests(g.uid, contest, sport, q.league);
  const leagueId = jf.leagueId;
  const [view, matchRows] = await Promise.all([
    contest ? runView(g.uid, contest, { now, leagueId }).catch(() => null) : null,
    contest ? roundMatches(contest).catch(() => []) : [],
  ]);
  const games = roundGames(matchRows);
  const tz = g.tz ?? null;
  // THE CLUBS THE ROUND DOES NOT PLAY (the CFP: seeds 1-4 on the Rd 1 bye, then every club that is out): their
  // players are listed too, tagged and last. Display only; the server still refuses them (rules.js refuseReason).
  const off = view && sport === 'cfb'
    ? offClubs({ contest, seeds: await cfpBracketSeeds(contest.season_year).catch((e) => { console.error('[run pick] seeds', e?.message); return []; }) }) : [];
  const offPool = off.length ? await cfbOffPool(contest, off).catch((e) => { console.error('[run pick] off pool', e?.message); return null; }) : null;
  const pool = offPool ? { ...view.pool, byClub: { ...(view.pool?.byClub ?? {}), ...offPool.byClub } } : view?.pool;
  const rows = view ? pickRows(pool, {
    off: new Map(off.map((c) => [String(c.teamId), c.state])), offName: roundName(contest?.meta?.round),
    pickRound: contest?.meta?.round ?? null,
    teamNames: new Map([...(view.clubs ?? []), ...off].map((c) => [String(c.teamId), c.name ?? c.abbr])),
    slot, lineup: lineupOfView(view), used: view.used, clubs: view.clubs, games, now, sport,
    kickoffLabel: (iso) => dateTimeLabel(iso, { tz, generic: true }), dateOf: (iso) => dateLabel(iso, { tz, weekday: false }),
  }) : [];
  const teams = (view?.clubs ?? []).filter((c) => !c.bye)
    .sort((a, b) => Number(a.seed ?? 99) - Number(b.seed ?? 99))
    .map((c) => ({ teamId: c.teamId, abbr: c.abbr, seed: c.seed ?? null }))
    .concat(off.filter((c) => offPool?.byClub?.[String(c.teamId)]?.length).map((c) => ({ teamId: c.teamId, abbr: c.abbr, seed: c.seed, off: c.state })));
  const asked = /^\d{1,10}$/.test(String(q.team ?? '')) ? String(q.team) : null;
  const dayMap = new Map();
  for (const r of rows) if (r.day && !dayMap.has(r.day)) dayMap.set(r.day, dateLabel(r.kickoffAt, { tz }));
  const days = [...dayMap].sort(([a], [b]) => a.localeCompare(b)).map(([key, label]) => ({ key, label }));
  const label = slot ? spec.slotLabel[slot] : null;
  const sealed = slot ? (view?.slots ?? []).find((s) => s.slot === slot && s.playerId != null && s.locked) ?? null : null;

  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="five" title={slot ? addLabel(slot).replace(/^\+ /, '') : 'Pick a player'} preview={g.preview} practice={g.practice} sport={sport}
          sub={slot ? `This slot takes ${slotTakes(slot)}.` : 'Every player still alive this round.'} />
        <p className="cf-note"><Link href={sixHref(sc.base, { league: leagueId })}>&#8249; Your six</Link></p>
        {sealed ? (
          // A SEALED SLOT HAS NO PICKER: its player's team has kicked off, so
          // the engine refuses every swap into it (refuseReason 'game_started').
          <p className="cf-note" data-sealed={slot}>Your {label} is locked - {sealed.name ? `${sealed.name}'s` : 'his'} team has kicked off, so this slot can no longer change.</p>
        ) : view?.phase === 'open' || !view ? (
          <CfpPicker sport={sport} base={sc.base} leagueId={leagueId} rows={rows} contestId={view?.contest?.id ?? null} slot={slot} slotLabel={label}
            teams={teams} days={days} offName={roundName(contest?.meta?.round)} uid={g.uid} initialTeam={asked && teams.some((t) => String(t.teamId) === asked) ? asked : null} canEnter={g.access.enter && view?.phase === 'open'} signinHref={g.signinHref} />
        ) : (
          <p className="cf-note">Every team in this round has kicked off. Your six is locked - follow it on Live.</p>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
