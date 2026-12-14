'use client';

// components/bracketGame/LeagueEntryChooser.js - on /bracket/cfp/board?league=<id>, before the lock: which of
// YOUR brackets play in this league (checkbox chips, up to the league's cap). JOIN-FIRST: only the ones checked
// count here; nothing checked = none of yours plays in this league (no fallback to the primary).
// The cap is enforced here for the feel of it and on the server (lib/bracketGame/leagueRules.js) for real.
//
// Props: leagueId, leagueName, cap, brackets [{ id, name, primary }], chosenIds [id], actions { saveEntries }.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { leagueBracketActions } from './actions.js';

export default function LeagueEntryChooser({ leagueId, leagueName = 'this league', cap = 1, brackets = [], chosenIds = [], actions = leagueBracketActions }) {
  const router = useRouter();
  const [sel, setSel] = useState(() => new Set(chosenIds));
  const [state, setState] = useState({ busy: false, ok: false, error: null });
  const atCap = sel.size >= cap;

  const toggle = (id) => {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id); else if (next.size < cap) next.add(id);
    setSel(next); setState({ busy: false, ok: false, error: null });
  };
  async function save() {
    if (state.busy) return;
    setState({ busy: true, ok: false, error: null });
    const r = await actions.saveEntries(leagueId, [...sel]).catch(() => ({ ok: false, line: 'Could not save. Try again.' }));
    if (r?.ok) { setState({ busy: false, ok: true, error: null }); router.refresh(); } else setState({ busy: false, ok: false, error: r?.line ?? 'Could not save. Try again.' });
  }

  return (
    <section className="bk-lc" data-league-chooser={leagueId} aria-label={`Your brackets in ${leagueName}`}>
      <span className="bk-lbl">YOUR BRACKETS IN {String(leagueName).toUpperCase()}</span>
      <p className="bk-hint" style={{ marginTop: 4 }}>
        Pick up to {cap} bracket{cap === 1 ? '' : 's'} to play here. Only the ones you pick count in this league.
      </p>
      <div className="bk-lc-chips" role="group" aria-label="Brackets that count">
        {brackets.map((b) => {
          const on = sel.has(b.id);
          return (
            <button key={b.id} type="button" className="bk-lc-chip" role="checkbox" aria-checked={on} data-entry={b.id}
              disabled={!on && atCap} onClick={() => toggle(b.id)}>
              <span className="bk-lc-box" aria-hidden="true">{on ? '✓' : ''}</span>
              {b.name}{b.primary ? ' ★' : ''}
            </button>
          );
        })}
      </div>
      {state.error ? <p className="cf-err" role="alert" data-chooser-error="1">{state.error}</p> : null}
      {state.ok ? <p className="bk-ok" data-chooser-saved="1">Saved.</p> : null}
      <button type="button" className="bk-save bk-lc-save" data-chooser-save="1" disabled={state.busy} onClick={save}>
        {state.busy ? 'SAVING...' : sel.size ? `PLAY ${sel.size} IN THIS LEAGUE` : 'PLAY NONE HERE'}
      </button>
    </section>
  );
}
