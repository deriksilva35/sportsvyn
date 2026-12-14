'use client';

// components/bracketGame/LeagueBracketSettings.js - "The Bracket" section of /leagues/<id>/settings (owner only).
// Entries per member (1-5), the scoring preset (Standard | Upset bonus | Seed x round | Flat 1 | Custom, with
// points per round for Custom) and the tiebreak (title score | total only | none). Editable until the contest
// lock; after it the form is read-only and the server refuses anyway (lib/bracketGame/leagueRules.js).
// With migration 160 not applied (`ready` false) it only says the settings open shortly.
//
// Props: leagueId, rules (the current), rounds [{ key, short, points }], locked, lockLabel, ready, canEdit (bracketAccess().enter), actions { saveRules }.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PRESETS, PRESET_LABEL, PRESET_HELP, TIEBREAKS, TIEBREAK_LABEL, TIEBREAK_HELP, MAX_ENTRIES, MIN_ENTRIES, validateRules, rulesLabel } from '../../lib/bracketGame/scoring.js';
import { leagueBracketActions } from './actions.js';

export default function LeagueBracketSettings({ leagueId, rules, rounds = [], locked = false, lockLabel = null, ready = true, canEdit = true, actions = leagueBracketActions }) {
  const router = useRouter();
  const [maxEntries, setMaxEntries] = useState(rules?.maxEntries ?? 1);
  const [preset, setPreset] = useState(rules?.preset ?? 'standard');
  const [tiebreak, setTiebreak] = useState(rules?.tiebreak ?? 'title');
  const [pts, setPts] = useState(() => rounds.map((r, i) => String(rules?.roundPoints?.[i] ?? r.points)));
  const [state, setState] = useState({ busy: false, ok: false, error: null });
  const shape = { rounds };
  const draft = { maxEntries, preset, tiebreak, roundPoints: preset === 'custom' ? pts : null };
  const v = validateRules(draft, shape);
  const off = locked || !ready || !canEdit;      // canEdit false: the admin can SEE the bracket (flag off) but not yet change anything
  const touch = (fn) => (x) => { fn(x); setState({ busy: false, ok: false, error: null }); };

  async function save(e) {
    e.preventDefault();
    if (off || state.busy) return;
    if (!v.ok) { setState({ busy: false, ok: false, error: v.line }); return; }
    setState({ busy: true, ok: false, error: null });
    const r = await actions.saveRules(leagueId, v.rules).catch(() => ({ ok: false, line: 'Could not save. Try again.' }));
    if (r?.ok) { setState({ busy: false, ok: true, error: null }); router.refresh(); } else setState({ busy: false, ok: false, error: r?.line ?? 'Could not save. Try again.' });
  }

  if (!ready) {
    return (
      <section className="lv-card lbs" aria-label="The Bracket" data-bracket-settings="soon">
        <span className="lv-field">The Bracket</span>
        <p className="lv-note">Entries per member, scoring and tiebreaks for the bracket open shortly. Check back soon.</p>
      </section>
    );
  }
  return (
    <form className="lv-card lbs" aria-label="The Bracket" data-bracket-settings={locked ? 'frozen' : 'open'} onSubmit={save}>
      <span className="lv-field">The Bracket</span>
      <p className="lv-note" data-rules-now="1">{locked ? `Frozen at the lock${lockLabel ? ` (${lockLabel})` : ''}: ` : 'Now: '}{rulesLabel(rules)}</p>

      <fieldset className="lbs-set" disabled={off}>
        <legend className="lbs-lg">Entries per member</legend>
        <div className="lbs-row" role="radiogroup" aria-label="Entries per member">
          {Array.from({ length: MAX_ENTRIES - MIN_ENTRIES + 1 }, (_, i) => i + MIN_ENTRIES).map((n) => (
            <button key={n} type="button" role="radio" aria-checked={maxEntries === n} className="lbs-num" data-entries={n} onClick={() => touch(setMaxEntries)(n)}>{n}</button>
          ))}
        </div>
      </fieldset>

      <fieldset className="lbs-set" disabled={off}>
        <legend className="lbs-lg">Scoring</legend>
        {PRESETS.map((p) => (
          <label key={p} className="lbs-opt">
            <input type="radio" name="preset" value={p} checked={preset === p} onChange={() => touch(setPreset)(p)} />
            <span><b>{PRESET_LABEL[p]}</b><small>{PRESET_HELP[p]}</small></span>
          </label>
        ))}
        {preset === 'custom' ? (
          <div className="lbs-custom" data-custom-points="1">
            {rounds.map((r, i) => (
              <label key={r.key} className="lbs-pt">
                <span>{r.short ?? r.key}</span>
                <input className="lv-input" inputMode="numeric" value={pts[i] ?? ''} aria-label={`Points for ${r.short ?? r.key}`}
                  onChange={(e) => touch(setPts)(pts.map((x, j) => (j === i ? e.target.value.replace(/\D/g, '').slice(0, 4) : x)))} />
              </label>
            ))}
          </div>
        ) : null}
      </fieldset>

      <fieldset className="lbs-set" disabled={off}>
        <legend className="lbs-lg">Tiebreak</legend>
        {TIEBREAKS.map((t) => (
          <label key={t} className="lbs-opt">
            <input type="radio" name="tiebreak" value={t} checked={tiebreak === t} onChange={() => touch(setTiebreak)(t)} />
            <span><b>{TIEBREAK_LABEL[t]}</b><small>{TIEBREAK_HELP[t]}</small></span>
          </label>
        ))}
      </fieldset>

      {state.error ? <p className="lv-err" role="alert" data-rules-error="1">{state.error}</p> : null}
      {state.ok ? <p className="lv-note" data-rules-saved="1">Saved. The league board uses these rules.</p> : null}
      {locked ? <p className="lv-note">The bracket is locked, so these rules can no longer change.</p>
        : !canEdit ? <p className="lv-note" data-rules-closed="1">The bracket is not open yet, so these rules are read-only.</p>
        : <button type="submit" className="lv-btn lv-btn--primary lv-btn--block" disabled={state.busy} data-rules-save="1">{state.busy ? 'Saving...' : 'Save bracket rules'}</button>}
    </form>
  );
}
