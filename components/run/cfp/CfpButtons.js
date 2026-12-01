'use client';

// components/run/cfp/CfpButtons.js - the two buttons that write: ADD (the
// picker's rows and the player card) and the slot's remove. Each is a thin
// call to app/actions/runCfp.js; the refusal it prints is the line the action
// returns (cfpView.reasonLine on the server), so the server and the button say
// one thing - and no engine module rides into the client bundle.

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveCfpPickAction, clearCfpPickAction } from '@/app/actions/runCfp';

const UNREACHABLE = 'That pick did not reach the server. Tap it again.';
const DID_NOT_SAVE = 'That pick did not save.';

export function CfpAddButton({ contestId, slot, player, disabled = false, label = 'ADD', after = '/run/cfp', wide = false }) {
  const router = useRouter();
  const [err, setErr] = useState(null);
  const [busy, start] = useTransition();
  const add = () => {
    if (disabled || busy) return;
    setErr(null);
    start(async () => {
      let r;
      try { r = await saveCfpPickAction(contestId, slot, player); } catch { r = { ok: false, line: UNREACHABLE }; }
      if (!r?.ok) { setErr(r?.line ?? DID_NOT_SAVE); return; }
      router.push(after);
      router.refresh();
    });
  };
  return (
    <span className="cf-addwrap">
      <button type="button" className={`cf-btn${wide ? ' wide' : ''}`} onClick={add} disabled={disabled || busy}
        data-add={player?.playerId} data-slot={slot ?? ''}>{busy ? '…' : label}</button>
      {err ? <span className="cf-err" role="alert">{err}</span> : null}
    </span>
  );
}

export function CfpClearButton({ contestId, slot }) {
  const router = useRouter();
  const [err, setErr] = useState(null);
  const [busy, start] = useTransition();
  const clear = () => {
    start(async () => {
      let r;
      try { r = await clearCfpPickAction(contestId, slot); } catch { r = { ok: false, line: UNREACHABLE }; }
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
