'use client';

// components/run/cfp/RunJoinStep.js - JOIN-FIRST, THE RUN: where a league join lands (/run/cfp/join?league=<id>).
//
//   YOUR SIX FOR THIS LEAGUE   "Same six as my Sportsvyn contest" (ON, the default) | "Pick a different six" (its own
//                              six, its own burned list). Every league entry also counts in the Sportsvyn contest
//                              (14 Dec): a reader with no Sportsvyn six gets one, and this league's six is linked to it.
//                              The 7 Dec yes/no step ("Also enter the Sportsvyn contest?") is gone: one line says so.
//   CONTINUE                   -> enterRunContestAction -> Your six on this league.
// RunSportsvynStep is the same step for the Sportsvyn contest alone (?to=sportsvyn).

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { enterRunContestAction } from '@/app/actions/runCfp';
import { sixHref, COUNTS_LINE } from '../../../lib/run/contestView.js';

const FAILED = 'Could not save. Try again.';

export default function RunJoinStep({ base = '/run/cfp', contestId, league, inSportsvyn = false, svFilled = 0, actions = { enter: enterRunContestAction } }) {
  const router = useRouter();
  const [mode, setMode] = useState('linked');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const name = league.crew ? `${league.name} · Crew` : league.name;

  async function go() {
    if (busy) return;
    setBusy(true); setMsg(null);
    const r = await actions.enter(contestId, { leagueId: league.id, linked: mode === 'linked' })
      .catch(() => ({ ok: false, line: FAILED }));
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? FAILED); return; }
    router.push(sixHref(base, { league: league.id }));
  }

  const opt = (key, title, sub, { recommended = false } = {}) => (
    <label className={`jf-opt${mode === key ? ' on' : ''}`} data-join-opt={key}>
      <input type="radio" name="six" checked={mode === key} onChange={() => { setMode(key); setMsg(null); }} />
      <span><b>{title}{recommended ? <em className="jf-rec" data-recommended="1">RECOMMENDED</em> : null}</b><small>{sub}</small></span>
    </label>
  );

  return (
    <section className="jf" data-run-join={league.id}>
      <div className="jf-enter-hd">
        <p className="jf-ok">✓ YOU&rsquo;RE IN</p>
        <p className="jf-h2">{String(name).toUpperCase()}</p>
        <p className="jf-sub2">NCAA Playoff Fantasy · Pick 6 players each round · One six per contest</p>
      </div>
      <p className="jf-lbl jf-lbl-ink">YOUR SIX FOR THIS LEAGUE</p>
      <div className="jf-opts">
        {opt('linked', 'Same six as my Sportsvyn contest', inSportsvyn && svFilled
          ? `${svFilled} of 6 set. Edits there show here too.`
          : 'Your Sportsvyn six, played here too. Edits show in both.', { recommended: true })}
        {opt('own', 'Pick a different six', 'A six just for this league, with its own burned list.')}
      </div>
      <p className="jf-counts jf-foot" data-counts-line="1">{COUNTS_LINE}</p>
      {msg ? <p className="cf-err" role="alert" data-join-error="1">{msg}</p> : null}
      <button type="button" className="jf-cta jf-go" disabled={busy} onClick={go} data-join-go="1">{busy ? 'SAVING...' : 'CONTINUE'}</button>
      <p className="jf-foot">Each contest keeps its own burned list.</p>
    </section>
  );
}

/** ?to=sportsvyn: enter the Sportsvyn contest (an empty six until you pick). */
export function RunSportsvynStep({ base = '/run/cfp', contestId, actions = { enter: enterRunContestAction } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function go() {
    if (busy) return;
    setBusy(true); setMsg(null);
    const r = await actions.enter(contestId, {}).catch(() => ({ ok: false, line: FAILED }));
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? FAILED); return; }
    router.push(base);
  }
  return (
    <section className="jf" data-run-join="sportsvyn">
      <div className="jf-enter-hd">
        <p className="jf-h2">THE SPORTSVYN CONTEST</p>
        <p className="jf-sub2">Free. The public board for everyone on Sportsvyn.</p>
      </div>
      <p className="jf-full">Your Sportsvyn six has its own burned list. Your leagues keep theirs.</p>
      {msg ? <p className="cf-err" role="alert">{msg}</p> : null}
      <button type="button" className="jf-cta jf-go" disabled={busy} onClick={go} data-sv-enter="1">{busy ? 'ENTERING...' : 'ENTER · PICK YOUR SIX'}</button>
    </section>
  );
}
