'use client';

// components/run/cfp/RunJoinStep.js - JOIN-FIRST, THE RUN: where a league join lands (/run/cfp/join?league=<id>).
//
//   YOUR SIX FOR THIS LEAGUE   Add my six (= "Same six as my Sportsvyn contest" ON) | Pick a different six (its own six,
//                              its own burned list)
//   Also enter the Sportsvyn contest?   only for a reader not in it; Yes | No, NOTHING preselected, nothing goes to the
//                              Sportsvyn contest unless Yes. "Add my six" needs the Sportsvyn contest, so with No it
//                              says so and waits for "Pick a different six".
//   CONTINUE                   -> enterRunContestAction -> Your six on this league.
// RunSportsvynStep is the same step for the Sportsvyn contest alone (?to=sportsvyn).

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { enterRunContestAction } from '@/app/actions/runCfp';
import { sixHref, joinState } from '../../../lib/run/contestView.js';

const FAILED = 'Could not save. Try again.';

export default function RunJoinStep({ base = '/run/cfp', contestId, league, inSportsvyn = false, svFilled = 0, actions = { enter: enterRunContestAction } }) {
  const router = useRouter();
  const [mode, setMode] = useState(null);
  const [sv, setSv] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const st = joinState({ mode, sv, inSportsvyn });
  const name = league.crew ? `${league.name} · Crew` : league.name;

  async function go() {
    if (busy || !st.go) return;
    setBusy(true); setMsg(null);
    const r = await actions.enter(contestId, { leagueId: league.id, linked: mode === 'linked', sportsvyn: sv === true })
      .catch(() => ({ ok: false, line: FAILED }));
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? FAILED); return; }
    router.push(sixHref(base, { league: league.id }));
  }

  const opt = (key, title, sub) => (
    <label className={`jf-opt${mode === key ? ' on' : ''}`} data-join-opt={key}>
      <input type="radio" name="six" checked={mode === key} onChange={() => { setMode(key); setMsg(null); }} />
      <span><b>{title}</b><small>{sub}</small></span>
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
        {opt('linked', 'Add my six', inSportsvyn
          ? `The six you play in the Sportsvyn contest${svFilled ? ` (${svFilled} of 6 set)` : ''}. Edits there show here too.`
          : 'The six you play in the Sportsvyn contest. Needs the Sportsvyn contest.')}
        {opt('own', 'Pick a different six', 'A six just for this league, with its own burned list.')}
      </div>
      {!inSportsvyn ? (
        <div className="jf-also" data-also-sv="1">
          <p className="jf-also-q">Also enter the Sportsvyn contest?</p>
          <p className="jf-also-l">Free. The public board for everyone on Sportsvyn. Only if you say yes.</p>
          <div className="jf-also-btns">
            <button type="button" className={`jf-yn${sv === true ? ' on' : ''}`} aria-pressed={sv === true} onClick={() => { setSv(true); setMsg(null); }} data-sv-yes="1">Yes, enter it</button>
            <button type="button" className={`jf-yn${sv === false ? ' on' : ''}`} aria-pressed={sv === false} onClick={() => { setSv(false); setMsg(null); }} data-sv-no="1">No thanks</button>
          </div>
        </div>
      ) : null}
      {st.line ? <p className="cf-err" data-join-line="1">{st.line}</p> : null}
      {msg ? <p className="cf-err" role="alert" data-join-error="1">{msg}</p> : null}
      <button type="button" className="jf-cta jf-go" disabled={busy || !st.go} onClick={go} data-join-go="1">{busy ? 'SAVING...' : 'CONTINUE'}</button>
      <p className="jf-foot">Coming in from a league invite. Nothing goes to the Sportsvyn contest unless you tap Yes. Each contest keeps its own burned list.</p>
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
