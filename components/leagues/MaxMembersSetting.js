'use client';

// components/leagues/MaxMembersSetting.js - the owner's "Max members" stepper on league settings (15 Dec).
// 2-100, never below the members already in. The action re-checks owner and count on the row; this only
// asks, then re-renders from the server so the number shown is the one the database has.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { setLeagueMaxMembersAction } from '@/app/actions/leagueTypes';
import { MEMBERS_MAX } from '@/lib/leagues/settings';

export default function MaxMembersSetting({ leagueId, value, members }) {
  const router = useRouter();
  const [n, setN] = useState(Number(value));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const floor = Math.max(2, Number(members) || 0);
  const dirty = n !== Number(value);

  async function save() {
    setBusy(true); setErr(null);
    const res = await setLeagueMaxMembersAction(leagueId, n).catch(() => ({ ok: false, reason: 'Could not save that' }));
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? 'Could not save that'); return; }
    router.refresh();
  }

  return (
    <div data-max-members-setting>
      <div className="lv-stepper">
        <span>Max members</span>
        <span className="lv-stepper-ctl">
          <button type="button" aria-label="Fewer" disabled={busy || n <= floor} onClick={() => setN(Math.max(floor, n - 1))}>&minus;</button>
          <span className="lv-stepper-n" data-max-members={n}>{n}</span>
          <button type="button" aria-label="More" disabled={busy || n >= MEMBERS_MAX} onClick={() => setN(Math.min(MEMBERS_MAX, n + 1))}>+</button>
        </span>
      </div>
      {dirty ? <button type="button" className="lv-btn lv-btn--quiet" disabled={busy} onClick={save} data-save-max-members>Save</button> : null}
      {err ? <p className="lv-err" role="alert">{err}</p> : null}
      <p className="lv-note">Between {floor} and {MEMBERS_MAX}. It can&rsquo;t go below the members already in.</p>
    </div>
  );
}
