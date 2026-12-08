'use client';

// components/bracketGame/BracketContests.js - WHERE THIS BRACKET PLAYS, on the pick screen (join-first).
//
//   the line    "In 2 contests · Manage ›" (1 contest; 0 -> "Not in a contest yet · Manage ›"); tapping opens the sheet
//   the sheet   the contest names, one checkbox per contest - the Sportsvyn contest and each of your leagues that plays The Bracket -
//               with "k of N used"; a contest at its cap is disabled unless this bracket is already in it.
//   AFTER A SAVE (mock Join2): when the saved bracket is in the Sportsvyn contest and one of your leagues does
//               not have it, the sheet opens as "✓ SAVED IN THE SPORTSVYN CONTEST / USE "<NAME>" IN A LEAGUE TOO?",
//               leagues only, nothing checked: ADD TO n LEAGUE(S) | Skip · I'll make a different one. Skipped once,
//               it does not ask again for that bracket on this device.
// BracketPicker announces a good save with a 'bk:saved' window event; this listens. Every rule (caps, the lock,
// membership) is the server's (lib/bracketGame/placements.js changePlacements); this shows its sentence.
//
// Props: entryId, name, inSportsvyn, leagueIds, sportsvyn { used, cap }, leagues [{ id, name, crew, cap, used }],
//   canEdit, actions { change }

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { contestActions } from './actions.js';

const SAVED_EVENT = 'bk:saved';
const skipKey = (id) => `bk-join2-skip-${id}`;
const used = (k, cap) => `${k} of ${cap} used`;

// "In 2 contests · Manage ›" / "In 1 contest · Manage ›" / "Not in a contest yet · Manage ›"
function contestsLine(n) {
  return `${n ? `In ${n} contest${n === 1 ? '' : 's'}` : 'Not in a contest yet'} · Manage ›`;
}

export default function BracketContests({
  entryId, name = 'My bracket', inSportsvyn = false, leagueIds = [], sportsvyn = { used: 0, cap: 5 }, leagues = [],
  canEdit = true, actions = contestActions,
}) {
  const router = useRouter();
  const [mode, setMode] = useState(null);          // null | 'edit' | 'saved'
  const [sel, setSel] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const has = (k) => (k === 'sv' ? inSportsvyn : leagueIds.includes(k));
  const lgName = (l) => (l.crew ? `${l.name} · Crew` : l.name);
  const outLeagues = leagues.filter((l) => !leagueIds.includes(l.id));

  useEffect(() => {
    if (!canEdit || entryId == null) return undefined;
    const on = (e) => {
      if (e?.detail?.entryId != null && Number(e.detail.entryId) !== Number(entryId)) return;
      if (!inSportsvyn || !outLeagues.length) return;
      let skipped = false;
      try { skipped = window.localStorage?.getItem(skipKey(entryId)) === '1'; } catch (err) { console.error('[bracket] storage', err?.message); }
      if (skipped) return;
      setSel(new Set()); setMsg(null); setMode('saved');
    };
    window.addEventListener(SAVED_EVENT, on);
    return () => window.removeEventListener(SAVED_EVENT, on);
  }, [canEdit, entryId, inSportsvyn, outLeagues.length]);

  if (entryId == null) return null;
  const where = [inSportsvyn ? 'Sportsvyn contest' : null, ...leagues.filter((l) => leagueIds.includes(l.id)).map(lgName)].filter(Boolean);

  const openEdit = () => { setSel(new Set([...(inSportsvyn ? ['sv'] : []), ...leagueIds])); setMsg(null); setMode('edit'); };
  const toggle = (k) => { const s = new Set(sel); if (s.has(k)) s.delete(k); else s.add(k); setSel(s); setMsg(null); };
  const atCap = (k, cap, u) => !has(k) && u >= cap;

  async function apply() {
    if (busy) return;
    const keys = mode === 'saved' ? [...sel] : ['sv', ...leagues.map((l) => l.id)];
    const add = keys.filter((k) => sel.has(k) && !has(k));
    const remove = mode === 'saved' ? [] : keys.filter((k) => !sel.has(k) && has(k));
    if (!add.length && !remove.length) { setMode(null); return; }
    setBusy(true); setMsg(null);
    const r = await actions.change(entryId, add, remove).catch(() => ({ ok: false, line: 'Could not save. Try again.' }));
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? 'Could not save. Try again.'); return; }
    setMode(null); router.refresh();
  }
  function skip() {
    try { window.localStorage?.setItem(skipKey(entryId), '1'); } catch (err) { console.error('[bracket] storage', err?.message); }
    setMode(null);
  }

  const row = (k, label, cap, u) => {
    const on = sel.has(k);
    return (
      <label key={k} className={`jf-chk${on ? ' on' : ''}`} data-contest-box={k}>
        <input type="checkbox" checked={on} disabled={atCap(k, cap, u)} onChange={() => toggle(k)} />
        <span><b>{label}</b><small>{atCap(k, cap, u) ? `${used(u, cap)} · full` : used(u, cap)}</small></span>
      </label>
    );
  };
  const nAdd = [...sel].filter((k) => !has(k)).length;

  return (
    <section className="jf-strip" data-bracket-contests={entryId} aria-label="Where this bracket plays">
      {canEdit ? (
        <button type="button" className="jf-line" data-contests-open="1" data-contests-line="1" onClick={openEdit}>{contestsLine(where.length)}</button>
      ) : <p className="jf-line" data-contests-line="1">{contestsLine(where.length)}</p>}

      {mode ? (
        <div className="jf-sheet" role="dialog" aria-modal="false" aria-label={mode === 'saved' ? 'Use it in a league too?' : 'Contests'} data-contests-sheet={mode}>
          <div className="jf-grab" aria-hidden="true" />
          {mode === 'saved' ? (
            <>
              <p className="jf-ok">✓ SAVED IN THE SPORTSVYN CONTEST</p>
              <p className="jf-h3">USE &ldquo;{String(name).toUpperCase()}&rdquo; IN A LEAGUE TOO?</p>
              {outLeagues.map((l) => row(l.id, lgName(l), l.cap, l.used))}
            </>
          ) : (
            <>
              <p className="jf-h3">WHERE &ldquo;{String(name).toUpperCase()}&rdquo; PLAYS</p>
              {row('sv', 'Sportsvyn contest', sportsvyn.cap, sportsvyn.used)}
              {leagues.map((l) => row(l.id, lgName(l), l.cap, l.used))}
              <p className="jf-note">Only the contests you tick count it. <Link href="/bracket/cfp/join">All contests</Link></p>
            </>
          )}
          {msg ? <p className="cf-err" role="alert" data-contests-error="1">{msg}</p> : null}
          {mode === 'saved' ? (
            <>
              <button type="button" className="jf-cta" disabled={busy || !nAdd} onClick={apply} data-contests-apply="1">
                {busy ? 'SAVING...' : `ADD TO ${nAdd || ''} LEAGUE${nAdd === 1 ? '' : 'S'}`.replace('  ', ' ')}
              </button>
              <button type="button" className="jf-skip" onClick={skip} data-contests-skip="1">Skip · I&rsquo;ll make a different one</button>
            </>
          ) : (
            <>
              <button type="button" className="jf-cta" disabled={busy} onClick={apply} data-contests-apply="1">{busy ? 'SAVING...' : 'SAVE'}</button>
              <button type="button" className="jf-skip" onClick={() => setMode(null)}>Cancel</button>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
