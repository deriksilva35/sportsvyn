// components/bracketGame/BracketTree.js - /bracket/cfp/<handle>, YOUR BRACKET: the POINTS / MAX LEFT /
// CHAMP tiles and one column per round. PURE: everything arrives scored.
//
// A COLUMN IS A ROUND OF THIS READER'S WINNERS (R1 4 -> QF 4 -> SF 2 -> champion 1), each box beside
// the game it feeds (treeColumns), with the matchup's seeds under it ("1 v 8": the bye seed against the
// winner they picked from round one).
// A BOX IS ONE GAME, AS THIS READER PICKED IT: the team they have winning it, coloured by the
// engine's own verdict on that slot (score.perSlot) - green = right, red + struck = wrong, red =
// the team is already out of the bracket so the pick cannot score, grey = still alive. The colours
// are never decided here.
//
// Props (plain JSON, built by app/bracket/cfp/load.js):
//   shape, picks, teams { [id]: { name, seed } }, per { [slotId]: 'right'|'wrong'|'dead'|'open' },
//   points, maxLeft, champId, editHref (the reader's own bracket before the lock), whose ("YOUR BRACKET")

import Link from 'next/link';
import { treeColumns } from './engine.js';
import BkMark from './BkMark.js';

const STATE = (per, slotId, picked) => (picked == null ? 'empty' : (per?.[slotId] ?? 'open'));

/** The column heads, short enough for 390px: R1 · 10 / QF · 20 / SF · 40 / TITLE · 80 (any shape: R<n>, TITLE last). */
const TAG = Object.freeze({ first_round: 'R1', quarterfinal: 'QF', semifinal: 'SF', final: 'TITLE' });
export const treeTag = (round, i, n) => (i === n - 1 ? 'TITLE' : TAG[round.key] ?? `R${i + 1}`);

/**
 * PURE. The matchup this reader has in a slot, as seeds: a side that enters by seed is that seed; a side
 * fed by an earlier game is the seed of the team they picked to win it (null = not picked yet).
 * -> [seedA|null, seedB|null]
 */
export function matchupSeeds(slot, picks = {}, teams = {}) {
  const side = (sd) => (sd?.seed != null ? sd.seed : sd?.from != null ? (teams[picks[sd.from]]?.seed ?? null) : null);
  return [side(slot.a), side(slot.b)];
}

export default function BracketTree({
  shape, picks = {}, teams = {}, per = {}, points = 0, maxLeft = 0, champId = null,
  editHref = null, whose = 'YOUR BRACKET', note = null, guess = null, rulesLine = null,
}) {
  const nameOf = (id) => (id == null ? null : teams[id]?.name ?? teams[id]?.abbr ?? `#${id}`);
  const finalSlot = shape.slots[shape.slots.length - 1];
  const champState = champId == null ? 'empty' : STATE(per, finalSlot?.id, champId);
  const champOut = champState === 'wrong' || champState === 'dead';
  const ordered = treeColumns(shape);
  const cols = shape.rounds.map((r, i) => ({ round: r, slots: ordered[i] }));

  return (
    <div className="bk-bracket" data-bracket-tree="1">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '0 0 8px' }}>
        {editHref ? <Link className="bk-back" href={editHref} data-edit-picks="1">&#8592; Edit picks</Link> : null}
        <span className="cf-lock" style={{ marginLeft: 'auto' }}>{whose}</span>
      </div>

      <div className="bk-tiles">
        <div className="bk-tile" data-tile="points"><div className="l">POINTS</div><b>{points}</b></div>
        <div className="bk-tile" data-tile="maxleft"><div className="l">MAX LEFT</div><b>{maxLeft}</b></div>
        <div className={`bk-tile champ${champOut ? ' out' : ''}`} data-tile="champ"><div className="l">CHAMP</div><b><BkMark team={teams[champId]} size={28} />{nameOf(champId)?.toUpperCase() ?? '–'}</b></div>
      </div>

      {rulesLine ? <p className="cf-note" data-rules-line="1" style={{ margin: '0 0 8px' }}>{rulesLine}</p> : null}
      {guess ? <p className="cf-note" data-guess="1" style={{ margin: '0 0 12px' }}>Title guess {guess}</p> : null}

      <div className="bk-tree-hd">
        {cols.map(({ round }, i) => <span key={round.key}>{treeTag(round, i, cols.length)}{rulesLine ? '' : ` · ${round.points}`}</span>)}
      </div>
      <div className="bk-tree">
        {cols.map(({ round, slots }) => (
          <div key={round.key} className="bk-col" data-round={round.key}>
            {slots.map((s) => {
              const t = picks[s.id] ?? null;
              const st = STATE(per, s.id, t);
              const [sa, sb] = matchupSeeds(s, picks, teams);
              return (
                <div key={s.id} className={`bk-box ${st}`} data-slot={s.id} data-state={st}>
                  {t == null ? '–' : <span className="bk-bx"><BkMark team={teams[t]} size={18} /><span className="t"><span className="full">{`${teams[t]?.seed ?? ''} ${nameOf(t)}`.trim()}</span><span className="ab">{`${teams[t]?.seed ?? ''} ${teams[t]?.abbr ?? nameOf(t)}`.trim()}</span></span></span>}
                  <small className="bk-vs" data-vs={s.id}>{sa ?? '?'} v {sb ?? '?'}</small>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="bk-legend" data-legend="1">
        <span><i className="right" />right</span>
        <span><i className="wrong" />wrong / out</span>
        <span><i />still alive</span>
      </div>
      {note ? <p className="cf-note">{note}</p> : null}
      <p className="cf-note">A team you had going further that is already out cannot score for you.</p>
    </div>
  );
}

/** The "hidden until the lock" panel: another reader's bracket before the lock (the engine returns { hidden: true }). */
export function BracketHidden({ name = null }) {
  return (
    <div className="cf-card bk-hide" data-bracket-hidden="1">
      <b>Hidden until the lock</b>
      <p className="cf-note" style={{ margin: 0 }}>{name ? `${name}'s bracket opens` : 'Brackets open'} once the first game kicks off. Yours is private until then, too.</p>
    </div>
  );
}
