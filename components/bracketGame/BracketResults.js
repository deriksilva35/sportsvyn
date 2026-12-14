// components/bracketGame/BracketResults.js - THE BRACKET TREE IN RESULTS MODE (The Run · CFP's Bracket tab).
//
// The same tree as BracketTree.js (treeColumns / treeTag: a column per round, each game beside the one it
// feeds), but nothing is picked and nothing is picked FROM: every game is read as it stands - the two clubs
// (TeamMark helmet via BkMark, seed, abbreviation), the kickoff in PT, the score when live or final.
// A side that has lost is dimmed and says OUT; a side not decided yet says TBD; the first-round byes sit
// under the Rd 1 games, greyed, "BYE · plays QF <date>". A dot marks a club the reader has a player on in the
// round in view; tapping a club opens the picker filtered to it. PURE: lib/run/cfpBracket.js built every prop.
//
// Props: shape (cfpShape()), rounds / byes (bracketModel()), mine ([teamId]), hrefFor(teamId), selected (round key)

import Link from 'next/link';
import { treeColumns } from './engine.js';
import { treeTag } from './BracketTree.js';
import BkMark from './BkMark.js';
import ScrollToRound from './ScrollToRound.js';

const srcLabel = (id) => (id ?? '').replace(/^R1-(\d+)v(\d+)$/, 'Winner $1 v $2').replace(/^QF-(\d)$/, 'Winner QF $1').replace(/^SF-.*/, 'Winner Semi');

function Side({ side, mine, hrefFor }) {
  const t = side.team;
  if (!t) {
    return (
      <div className="br-side tbd" data-side-state="tbd">
        <span className="br-ab">TBD</span>
        {side.src ? <small>{srcLabel(side.src)}</small> : null}
      </div>
    );
  }
  return (
    <Link className={`br-side ${side.state}`} href={hrefFor(t.teamId)} data-team={t.teamId} data-side-state={side.state} data-mine={mine ? '1' : undefined}>
      <BkMark team={t} size={22} />
      <span className="br-seed">{t.seed}</span>
      <b className="br-ab">{t.abbr}</b>
      {mine ? <i className="br-dot" data-dot="1" role="img" aria-label="You have a player here" /> : null}
      <span className="br-end">
        {side.state === 'out' ? <em className="br-out" data-out="1">OUT</em> : null}
        {side.score != null ? <span className="br-sc">{side.score}</span> : null}
      </span>
    </Link>
  );
}

function Game({ g, mine, hrefFor }) {
  const foot = g.status === 'final' ? 'Final' : g.status === 'live' ? 'LIVE' : [g.bowl, g.when ?? 'TBD'].filter(Boolean).join(' · ');
  return (
    <div className={`br-game ${g.status}`} data-slot={g.id} data-status={g.status}>
      {g.sides.map((s, i) => <Side key={i} side={s} mine={s.team != null && mine.has(s.team.teamId)} hrefFor={hrefFor} />)}
      <small className="br-when" data-when="1">{g.status === 'final' && g.when ? `Final · ${g.when}` : foot}</small>
    </div>
  );
}

export default function BracketResults({ shape, rounds = [], byes = [], mine = [], hrefFor, selected = null }) {
  const mineSet = new Set((mine ?? []).map(Number));
  const byId = new Map(rounds.flatMap((r) => r.games.map((g) => [g.id, g])));
  const cols = treeColumns(shape);
  return (
    <div className="br-tree" data-bracket-results="1">
      <div className="br-scroll" data-scroll="1">
        <ScrollToRound round={selected} />
        {shape.rounds.map((r, i) => (
          <section key={r.key} className="br-col" data-round={r.key} data-selected={selected === r.key ? '1' : undefined} id={`br-${r.key}`}>
            <h3 className="br-hd" data-tag={treeTag(r, i, shape.rounds.length)}>{rounds[i]?.name}</h3>
            {cols[i].map((s) => <Game key={s.id} g={byId.get(s.id)} mine={mineSet} hrefFor={hrefFor} />)}
            {i === 0 && byes.length ? (
              <div className="br-byes" data-byes="1">
                <h4>Bye · seeds {byes[0].seed}-{byes[byes.length - 1].seed}</h4>
                {byes.map((b) => b.team ? (
                  <Link key={b.seed} className="br-side bye" href={hrefFor(b.team.teamId)} data-team={b.team.teamId} data-side-state="bye" data-mine={mineSet.has(b.team.teamId) ? '1' : undefined}>
                    <BkMark team={b.team} size={22} />
                    <span className="br-seed">{b.seed}</span>
                    <b className="br-ab">{b.team.abbr}</b>
                    {mineSet.has(b.team.teamId) ? <i className="br-dot" data-dot="1" role="img" aria-label="You have a player here" /> : null}
                    <small className="br-byeline" data-bye-line="1">{`BYE · plays QF${b.plays ? ` ${b.plays}` : ''}`}</small>
                  </Link>
                ) : null)}
              </div>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
