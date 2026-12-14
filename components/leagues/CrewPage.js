// components/leagues/CrewPage.js - a CREW's page (locked LeagueCrew mock): the game switcher, one game's
// ranking of ONLY the members with an entry in it, "N of M playing", and "Nudge them".
// Server component; every number is lib/leagues/crewBoard.js's.

import Link from 'next/link';
import NudgeButton from '@/components/leagues/NudgeButton';
import { gameName } from '@/lib/leagues/leagueType';
import { leagueHref } from '@/lib/leagues/nav';

const who = (r, uid) => (r.userId === uid ? 'You' : r.handle ? `@${r.handle}` : 'A member');
const fmt = (n) => (n == null ? '–' : Number(n).toFixed(1));

export default function CrewPage({ league, uid, isOwner, games, current, tab }) {
  const n = league.members.length;
  return (
    <div className="lv lv-league lh" data-crew-page>
      <header className="lv-lhead">
        <div className="lv-lhead-top">
          <span className="lh-eyebrow">Crew &middot; every game</span>
          <span className="lv-lhead-invite">
            {isOwner ? <Link className="lv-btn lv-btn--quiet" href={`/leagues/${league.id}/settings`}>Settings</Link> : null}
          </span>
        </div>
        <h1 className="lv-lname">{league.name}</h1>
        <p className="lv-sub">{n} {n === 1 ? 'member' : 'members'} &middot; <Link href={leagueHref(league.id, 'standings')}>Standings</Link> &middot; <Link href={leagueHref(league.id, 'members')}>Members &amp; invite</Link></p>
      </header>

      {games.length ? (
        <nav className="lh-chips" aria-label="Games">
          {games.map((g) => (
            <Link key={g.tab} href={`/leagues/${league.id}?game=${g.tab}`} className={g.tab === current?.tab ? 'lh-chip on' : 'lh-chip'}
              aria-current={g.tab === current?.tab ? 'true' : undefined} data-game-tab={g.tab}>{g.name}</Link>
          ))}
        </nav>
      ) : (
        <p className="lv-empty">No games yet. Play one and your crew shows up here.</p>
      )}

      {current && tab ? (
        <section aria-label={current.name} data-crew-tab={current.tab}>
          <div className="lv-card-top">
            <span className="lv-kicker" style={{ padding: 0 }}>{current.name}</span>
            <span className="lv-note" data-playing>{tab.playing} of {tab.of} playing</span>
          </div>
          {tab.rows.length ? (
            <>
              <div className="lh-row lh-row--head"><span>#</span><span>Player</span><span>{tab.lastLabel}</span><span>Total</span></div>
              {tab.rows.map((r) => (
                <div className={`lh-row${r.userId === uid ? ' lh-row--me' : ''}`} key={r.userId} data-crew-row={r.userId}>
                  <span className="lh-rank">{r.rank ?? '–'}</span>
                  <span className="lh-who"><span className="lh-name"><span className="lh-handle">{who(r, uid)}</span></span></span>
                  <span className="lh-last">{fmt(r.last)}</span>
                  <span className="lh-total">{fmt(r.total)}</span>
                </div>
              ))}
            </>
          ) : (
            <p className="lv-empty">Nobody in the crew has played {gameName(current.game, current.sport)} yet.</p>
          )}
          {tab.missing.length ? (
            <div className="lv-card-top" style={{ paddingTop: 10 }}>
              <span className="lv-note" data-missing>{tab.missing.length} {tab.missing.length === 1 ? 'member hasn’t' : 'members haven’t'} played {gameName(current.game, current.sport)} yet.</span>
              <NudgeButton leagueId={league.id} tab={current.tab} />
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
