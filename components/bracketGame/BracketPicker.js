'use client';

// components/bracketGame/BracketPicker.js - /bracket/cfp, screen 1: fill your bracket.
//
// THE ENGINE DECIDES, THIS DRAWS. Who can be picked in a slot is picks.options(); a click is
// picks.setPick(), which flows the pick forward and reports which later picks it cleared; the
// count and the champion are picks.progress / picks.champion (all through ./engine.js). Nothing
// here knows "CFP", "12" or "4 rounds": the rounds, the slots and the points come from `shape`.
//
// A CHANGE THAT CLEARS LATER PICKS SAYS SO, naming each one, right where the reader is looking
// (the warning under the game cards) - never silently.
//
// Props are plain JSON from the server page (app/bracket/cfp/page.js):
//   shape, fieldPairs [[seed, teamId]], teams { [id]: { name, abbr, seed } },
//   games { [slotId]: { bowl, when, strip } } - load.js gamesFrom: R1 = label + kickoff; later rounds = strip "Peach Bowl · Jan 1"
//   picks, tb {champ, opp}  - what the reader has saved
//   locksLabel  - "Fri Dec 18 · 5:00 PM PT", formatted on the server in the reader's zone
//   canEdit (signed in, not locked), signinHref
//   entryId - the bracket being edited (BracketSwitcher's ?b=); null = the primary / the one legacy bracket

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import BkMark from './BkMark.js';
import { fieldOf, slotTeams, applyPick, progressOf, championOf, isComplete, slotsOfRound, parseTb, roundOfSlot, titleSlotOf } from './engine.js';
import { roundWord } from './BracketHead.js';
import { saveBracketCall } from './actions.js';

const roundOf = (shape, key) => shape.rounds.find((r) => r.key === key);

export default function BracketPicker({
  shape, fieldPairs = [], teams = {}, games = {}, picks: savedPicks = {}, tb: savedTb = null,
  canEdit = false, nudgeWhen = null, signinHref = '/signin', save = saveBracketCall, entryId = null,
}) {
  const router = useRouter();
  const field = useMemo(() => fieldOf(fieldPairs), [fieldPairs]);
  const [picks, setPicks] = useState(savedPicks ?? {});
  const [champIn, setChampIn] = useState(savedTb?.champ != null ? String(savedTb.champ) : '');
  const [oppIn, setOppIn] = useState(savedTb?.opp != null ? String(savedTb.opp) : '');
  const [warn, setWarn] = useState(null);
  const [state, setState] = useState({ saving: false, ok: null, error: null });

  const firstOpen = shape.rounds.find((r) => slotsOfRound(shape, r.key).some((s) => picks[s.id] == null)) ?? shape.rounds[0];
  const [roundKey, setRoundKey] = useState(firstOpen.key);
  const round = roundOf(shape, roundKey) ?? shape.rounds[0];

  const { made, total } = progressOf(shape, picks);
  const champId = championOf(shape, picks);
  const finalSlot = titleSlotOf(shape);
  const finalTeams = finalSlot ? slotTeams(shape, field, picks, finalSlot.id) : [null, null];
  const oppId = champId == null ? null : finalTeams.find((t) => t != null && String(t) !== String(champId)) ?? null;
  const nameOf = (id) => (id == null ? null : teams[id]?.name ?? teams[id]?.abbr ?? `#${id}`);
  const tb = parseTb(champIn, oppIn);
  const tbBlank = champIn.trim() === '' && oppIn.trim() === '';

  const slotWord = (slotId) => {
    const s = shape.slots.find((x) => x.id === slotId);
    return s ? (roundOfSlot(shape, s)?.label ?? slotId) : slotId;
  };

  function pick(slotId, teamId) {
    if (!canEdit || teamId == null || picks[slotId] === teamId) return;
    const r = applyPick(shape, field, picks, slotId, teamId);
    setPicks(r.picks);
    setState({ saving: false, ok: null, error: null });
    setWarn(r.cleared.length
      ? r.cleared.map((id) => ({ id, team: nameOf(picks[id]), where: slotWord(id) }))
      : null);
  }

  async function onSave() {
    if (!canEdit || state.saving) return;
    if (!tbBlank && (!tb || tb.champ <= tb.opp || tb.champ > 150 || tb.opp > 150)) {
      setState({ saving: false, ok: null, error: 'Title-game score: whole numbers up to 150, your champion higher.' });
      return;
    }
    setState({ saving: true, ok: null, error: null });
    const r = await save(picks, tbBlank ? null : tb, entryId).catch(() => ({ ok: false, line: 'Could not save your bracket.' }));
    if (r?.ok) {
      setState({ saving: false, ok: true, error: null });
      setWarn(null);
      // BracketContests (join-first) listens: a save in the Sportsvyn contest may offer "use it in a league too?"
      if (typeof window !== 'undefined') window.dispatchEvent(new window.CustomEvent('bk:saved', { detail: { entryId: r.entryId ?? entryId } }));
      router.refresh();
    } else setState({ saving: false, ok: null, error: r?.line ?? 'Could not save your bracket.' });
  }

  const slots = slotsOfRound(shape, round.key);
  const done = (r) => slotsOfRound(shape, r.key).every((s) => picks[s.id] != null);
  const complete = isComplete(shape, picks, tb);

  return (
    <div className="bk-picker" data-bracket-picker="1" data-made={made} data-total={total}>
      <div className="bk-prog" data-progress="1">
        <div className="bk-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={made}>
          <i style={{ width: `${total ? Math.round((made / total) * 100) : 0}%` }} />
        </div>
        <b>{made} of {total}</b>
      </div>

      {canEdit && nudgeWhen && made < total
        ? <p className="bk-hint" data-nudge="1" style={{ margin: '6px 0 0' }}>{made} of {total} - finish before {nudgeWhen}</p> : null}

      <div className="bk-chips" role="group" aria-label="Rounds" style={{ marginTop: 12 }}>
        {shape.rounds.map((r) => (
          <button key={r.key} type="button" className="bk-chip" aria-pressed={r.key === round.key} data-round-chip={r.key}
            data-done={done(r) ? '1' : '0'} onClick={() => setRoundKey(r.key)}>
            {roundWord(r)}{done(r) ? ' ✓' : ''}
          </button>
        ))}
      </div>

      <div className="bk-sec">
        <h2>{slots.length > 1 && !/(s|round)$/i.test(round.label) ? `${round.label}s` : round.label}</h2>
        <small>{round.points} pts each</small>
      </div>

      <div className="bk-games">
        {slots.map((s) => {
          const [a, b] = slotTeams(shape, field, picks, s.id);
          const g = games[s.id] ?? null;
          return (
            <div key={s.id} className="bk-game" data-slot={s.id}>
              <div className="bk-game-hd" data-strip={s.id}><span>{g?.strip ?? g?.bowl ?? round.label}</span>{g?.when ? <span>{g.when}</span> : null}</div>
              {[a, b].map((t, i) => {
                const on = t != null && picks[s.id] === t;
                return t == null ? (
                  <button key={i} type="button" className="bk-team tbd" disabled data-tbd="1">
                    <span className="bk-seed">–</span><span className="bk-nm">Decided by an earlier pick</span>
                  </button>
                ) : (
                  <button key={t} type="button" className={`bk-team${on ? ' on' : ''}`} aria-pressed={on} disabled={!canEdit}
                    data-team={t} onClick={() => pick(s.id, t)}>
                    <BkMark team={teams[t]} size={28} />
                    <span className="bk-seed">{teams[t]?.seed ?? ''}</span>
                    <span className="bk-nm">{nameOf(t)}</span>
                    {on ? <span className="bk-mark">YOUR PICK</span> : null}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>

      {warn ? (
        <p className="bk-warn" role="status" data-clear-warning="1">
          <b>That change cleared {warn.length === 1 ? 'a later pick' : `${warn.length} later picks`}.</b>{' '}
          {warn.map((w, i) => (
            <span key={w.id} data-cleared={w.id}>{i ? ', ' : ''}{w.team ? `${w.team} in the ${w.where}` : `your ${w.where} pick`}</span>
          ))}
          {' '}- pick them again to keep a full bracket.
        </p>
      ) : null}

      <div className="bk-foot">
        <div data-champion="1">
          <span className="bk-lbl">YOUR CHAMPION</span>
          {champId != null
            ? <div className="bk-champ"><BkMark team={teams[champId]} size={28} />{nameOf(champId)}</div>
            : <div className="bk-champ none">Pick the title game to set it</div>}
        </div>

        <div>
          <span className="bk-lbl">TIEBREAK · GUESS THE TITLE GAME SCORE</span>
          <div className="bk-tb">
            <span className="nm"><BkMark team={teams[champId]} size={18} />{nameOf(champId) ?? 'Your champ'}</span>
            <input className="bk-in" type="text" inputMode="numeric" placeholder="31" maxLength={3} value={champIn}
              aria-label={`${nameOf(champId) ?? 'Your champion'}'s points`} disabled={!canEdit}
              onChange={(e) => setChampIn(e.target.value.replace(/\D/g, ''))} data-tb="champ" />
            <span className="dash">–</span>
            <input className="bk-in" type="text" inputMode="numeric" placeholder="24" maxLength={3} value={oppIn}
              aria-label={`${nameOf(oppId) ?? 'Opponent'}'s points`} disabled={!canEdit}
              onChange={(e) => setOppIn(e.target.value.replace(/\D/g, ''))} data-tb="opp" />
            <span className="nm"><BkMark team={teams[oppId]} size={18} />{nameOf(oppId) ?? 'Opponent'}</span>
          </div>
          <p className="bk-hint">Ties go to the closest total (31 + 24 = 55). Still tied: closest winning margin.</p>
        </div>

        {state.error ? <p className="cf-err" role="alert" data-save-error="1">{state.error}</p> : null}
        {state.ok ? <p className="bk-ok" data-saved="1">{complete ? 'Saved. It counts in every contest you entered it in.' : `Saved · ${made} of ${total}. Finish the rest and the title score.`}</p> : null}

        {canEdit ? (
          <button type="button" className="bk-save" onClick={onSave} disabled={state.saving} data-save="1">
            {state.saving ? 'SAVING...' : `SAVE · ${made} OF ${total}`}
          </button>
        ) : (
          <Link className="cf-btn wide bk-cta" href={signinHref} data-signin="1">SIGN IN TO FILL YOUR BRACKET</Link>
        )}
      </div>
    </div>
  );
}
