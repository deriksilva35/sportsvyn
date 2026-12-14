// components/bracketGame/BracketHow.js - /bracket/cfp/how: the rules, GENERATED from the shape
// (rounds, points per round, games per round, the maximum) so a retune of the shape retunes this
// page. The only typed numbers are the tiebreak's worked example. PURE.

import { roundWord } from './BracketHead.js';

/** The rule lines, from the shape. Exported so a test can hold the page to the shape. */
export function bracketRules(shape, { lockLabel = null } = {}) {
  const games = shape.slots.length;
  const rows = shape.rounds.map((r, i) => ({ round: r, n: shape.slots.filter((s) => s.round === i).length }));
  const max = rows.reduce((t, x) => t + x.n * x.round.points, 0);
  return {
    max,
    games,
    rounds: rows.map((x) => ({ key: x.round.key, label: roundWord(x.round), games: x.n, points: x.round.points })),
    rules: [
      `Pick the winner of all ${games} games, round by round. Each pick flows forward: the teams you pick are the teams you get to choose between in the next round.`,
      `A correct pick scores by round: ${rows.map((x) => `${roundWord(x.round)} ${x.round.points}`).join(', ')}. The most you can score is ${max}.`,
      'MAX is the most you can still score: a pick only counts toward it while that team is still alive. A team you had going further that is already out cannot score for you.',
      'Change an early pick and any later pick that needed that team is cleared - the screen tells you which ones, so you can pick them again.',
      `${lockLabel ? `Picks lock ${lockLabel}` : 'Picks lock when the first game kicks off'}. Until then you can change your bracket as often as you like; after it, nobody can. Other players' brackets stay hidden until the lock.`,
      'Your bracket counts on the board once all of it is picked and you have guessed the title game score.',
      'TIEBREAK: guess the title game score. Ties go to the closest total (31 + 24 = 55), then the closest winning margin. It only decides anything once the title game is final.',
      'A bracket counts only in the contests you enter it in. The Sportsvyn contest is one you join, like a league: up to 5 brackets there, one public board. Each league sets how many brackets each member enters and how they score. House entries (The_Chalk, The_Fade, The_Gut) play only in the Sportsvyn contest, are marked, and never win prizes.',
    ],
  };
}

export default function BracketHow({ shape, lockLabel = null }) {
  const { rules, rounds, max } = bracketRules(shape, { lockLabel });
  return (
    <>
      <div className="cf-sec"><h2>The rules</h2></div>
      <div className="cf-card">
        <ol className="cf-rules">
          {rules.map((r, i) => <li key={i} data-rule={i + 1}>{r}</li>)}
        </ol>
      </div>
      <div className="cf-sec"><h2>Scoring</h2><small>{max} max</small></div>
      <div className="cf-card">
        <div className="cf-score" data-scoring="1">
          {rounds.flatMap((r) => [
            <div key={`${r.key}-l`} data-score-key={r.key}>{r.label} · {r.games} {r.games === 1 ? 'game' : 'games'}</div>,
            <div key={`${r.key}-v`} className="v" data-score-value={r.key}>{r.points} each</div>,
          ])}
        </div>
      </div>
    </>
  );
}
