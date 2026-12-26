'use client';

// components/run/cfp/CfpButtons.js - the two buttons that write: ADD (the
// picker's rows and the player card) and the slot's remove. Each is a thin
// call to app/actions/runCfp.js; the refusal it prints is the line the action
// returns (cfpView.reasonLine on the server), so the server and the button say
// one thing - and no engine module rides into the client bundle.

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveCfpPickAction, clearCfpPickAction, submitSixAction } from '@/app/actions/runCfp';

const UNREACHABLE = 'That pick did not reach the server. Tap it again.';
const DID_NOT_SAVE = 'That pick did not save.';

// leagueId: the CONTEST the pick is for (join-first) - null is the Sportsvyn contest, a league id its six.
export function CfpAddButton({ contestId, slot, player, disabled = false, label = 'ADD', after = '/run/cfp', wide = false, leagueId = null }) {
  const router = useRouter();
  const [err, setErr] = useState(null);
  const [busy, start] = useTransition();
  const [saved, setSaved] = useState(false);
  // A SAVED PICK GOES STRAIGHT BACK TO THE ROSTER (no extra tap): the action has already invalidated
  // the roster's cached render (revalidatePath), so one push lands on the page with the new player
  // in his slot. No router.refresh() after it - that re-fetched the pick list and raced the push.
  // A refusal stays on this list and prints the server's sentence; the button is live again.
  const add = () => {
    if (disabled || busy || saved) return;
    setErr(null);
    start(async () => {
      let r;
      try { r = await saveCfpPickAction(contestId, slot, player, leagueId); } catch { r = { ok: false, line: UNREACHABLE }; }
      if (!r?.ok) { setErr(r?.line ?? DID_NOT_SAVE); return; }
      setSaved(true);
      router.push(after);
    });
  };
  return (
    <span className="cf-addwrap">
      <button type="button" className={`cf-btn${wide ? ' wide' : ''}`} onClick={add} disabled={disabled || busy || saved}
        data-add={player?.playerId} data-slot={slot ?? ''}>{saved ? 'ADDED' : busy ? 'ADDING' : label}</button>
      {err ? <span className="cf-err" role="alert">{err}</span> : null}
    </span>
  );
}

export function CfpClearButton({ contestId, slot, leagueId = null }) {
  const router = useRouter();
  const [err, setErr] = useState(null);
  const [busy, start] = useTransition();
  const clear = () => {
    start(async () => {
      let r;
      try { r = await clearCfpPickAction(contestId, slot, leagueId); } catch { r = { ok: false, line: UNREACHABLE }; }
      if (!r?.ok) { setErr(r?.line ?? DID_NOT_SAVE); return; }
      router.refresh();
    });
  };
  return (
    <>
      <button type="button" className="cf-x" onClick={clear} disabled={busy} data-clear={slot} aria-label="Remove">Remove</button>
      {err ? <span className="cf-err" role="alert">{err}</span> : null}
    </>
  );
}

// "Submit six": a receipt on a full six, never a gate (lib/run/submitSix.js). `submit` is the server's state
// (runView().submit); the label and the enabled flag come from it, so the button says what the server knows.
// After a tap the server's confirmation line shows and the roster re-renders as "Submitted \u2713".
const SUBMITTED_LINE = 'Your six is in \u2713. You can still swap players until each kickoff.';
export function CfpSubmitButton({ contestId, submit, leagueId = null }) {
  const router = useRouter();
  const [err, setErr] = useState(null);
  const [busy, start] = useTransition();
  const [done, setDone] = useState(false);
  const sent = done && submit.state !== 'submit_changes';
  const label = sent || submit.state === 'submitted' ? 'Submitted \u2713' : submit.label;
  const go = () => {
    if (!submit.enabled || busy || sent) return;
    setErr(null);
    start(async () => {
      let r;
      try { r = await submitSixAction(contestId, leagueId); } catch { r = { ok: false, line: 'That did not reach the server. Tap it again.' }; }
      if (!r?.ok) { setErr(r?.line ?? 'That did not submit.'); return; }
      setDone(true);
      router.refresh();
    });
  };
  return (
    <div className="cf-submit" style={{ margin: "12px 0" }} data-submit-state={sent ? 'submitted' : submit.state}>
      <button type="button" className="cf-btn wide" onClick={go} disabled={!submit.enabled || busy || sent} data-submit-six>
        {busy ? 'Submitting' : label}
      </button>
      {sent || submit.state === 'submitted' ? <p className="cf-note" role="status" data-submit-line>{SUBMITTED_LINE}</p> : null}
      {err ? <span className="cf-err" role="alert">{err}</span> : null}
    </div>
  );
}
