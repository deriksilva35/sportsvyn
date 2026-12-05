'use client';

// components/leagues/NudgeButton.js - "Nudge them" on a crew's game tab: one in-app 'nudge' invite to each
// member with no entry in this game. Any crew member may tap it; a member is nudged at most once a day
// per crew (lib/leagues/leagueInvites.js), so a second tap says so instead of pinging again.

import { useState } from 'react';
import { nudgeCrewAction } from '@/app/actions/leagueTypes';

export default function NudgeButton({ leagueId, tab }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  async function nudge() {
    setBusy(true); setNote(null);
    const res = await nudgeCrewAction(leagueId, tab).catch(() => ({ ok: false, reason: 'Could not nudge' }));
    setBusy(false);
    if (!res?.ok) { setNote(res?.reason ?? 'Could not nudge'); return; }
    setNote(res.sent > 0 ? `Nudged ${res.sent}` : res.skipped > 0 ? 'Already nudged today' : 'Nobody to nudge');
  }

  return (
    <span data-nudge>
      <button type="button" className="lv-btn lv-btn--quiet" disabled={busy} onClick={nudge}>Nudge them</button>
      {note ? <span className="lv-note" role="status" style={{ marginLeft: 8 }}>{note}</span> : null}
    </span>
  );
}
