'use client';

// components/leagues/ScopeSwitch.js - the owner's TYPE switch (locked LeagueSettings mock):
// "League · <game> only" / "Crew · every game". The action re-checks owner; this only asks, then
// re-renders from the server so the type shown is the one the database has.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { setLeagueScopeAction } from '@/app/actions/leagueTypes';

export default function ScopeSwitch({ leagueId, scope, labels, help }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function pick(next) {
    if (next === scope || busy) return;
    setBusy(true); setErr(null);
    const res = await setLeagueScopeAction(leagueId, next).catch(() => ({ ok: false, reason: 'Could not change the type' }));
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? 'Could not change the type'); return; }
    router.refresh();
  }

  return (
    <div data-scope-switch>
      <span className="lv-field">Type</span>
      <div className="lv-seg" role="group" aria-label="League type">
        {['league', 'crew'].map((k) => (
          <button key={k} type="button" aria-pressed={scope === k} disabled={busy}
            onClick={() => pick(k)} data-scope={k}>{labels[k]}</button>
        ))}
      </div>
      {err ? <p className="lv-err" role="alert">{err}</p> : null}
      <p className="lv-note">{help}</p>
    </div>
  );
}
