'use client';

// components/leagues/LeagueDangerSheet.js - the confirm sheet for the two ways out of a league.
//   mode 'delete'  the OWNER's "Delete league": the button stays disabled until the league's name is typed exactly
//                  (lib/leagues/leagueDeleteRules.js nameMatches - trimmed, case-sensitive; the same rule the server runs).
//   mode 'leave'   a MEMBER's "Leave league": a plain confirm, nothing to type.
// Both are red (the danger token). The server actions re-check owner / member / kind on the rows; this only asks.

import { useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { deleteLeagueAction, leaveLeagueAction } from '@/app/actions/leagues';
import { nameMatches } from '@/lib/leagues/leagueDeleteRules';

const COPY = {
  delete: {
    open: 'Delete league',
    title: 'Delete this league?',
    body: 'The league, its members, invites and standings are removed for everyone. Nobody is notified. Every bracket and pick stays - they keep counting in any other contest they are in. This cannot be undone.',
    go: 'Delete league',
  },
  leave: {
    open: 'Leave league',
    title: 'Leave this league?',
    body: 'You come off its board and your entries stop counting here. Your brackets and picks are not deleted, and they keep counting in any other contest they are in. The invite code still works if you want back in.',
    go: 'Leave league',
  },
};

export default function LeagueDangerSheet({ mode, leagueId, name }) {
  const router = useRouter();
  const c = COPY[mode];
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const ready = mode === 'leave' || nameMatches(typed, name);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function go() {
    if (!ready || busy) return;
    setBusy(true); setErr(null);
    const res = await (mode === 'delete' ? deleteLeagueAction(leagueId, typed) : leaveLeagueAction(leagueId))
      .catch(() => ({ ok: false, reason: 'That did not go through - try again' }));
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? 'That did not go through - try again'); return; }
    router.push('/leagues');
    router.refresh();
  }

  return (
    <>
      <button type="button" className="lv-btn lv-btn--danger lv-btn--block" data-danger-open={mode}
        onClick={() => { setTyped(''); setErr(null); setOpen(true); }}>{c.open}</button>
      {open && (
        <div className="lv-scrim" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !busy) setOpen(false); }}>
          <div className="lv-sheet" role="dialog" aria-modal="true" aria-label={c.title} data-danger-sheet={mode}>
            <span className="lv-grab" aria-hidden="true" />
            <div className="lv-sheet-head">
              <h2 className="lv-sheet-title">{c.title}</h2>
              <button type="button" className="lv-x" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
            </div>
            <p className="lv-note">{c.body}</p>
            {mode === 'delete' && (
              <>
                <label className="lv-field" htmlFor={fieldId}>Type <b className="lv-danger-name">{name}</b> to confirm</label>
                <input id={fieldId} className="lv-input" value={typed} autoComplete="off" autoCapitalize="off" spellCheck={false}
                  onChange={(e) => setTyped(e.target.value)} data-confirm-name />
              </>
            )}
            {err ? <p className="lv-err" role="alert">{err}</p> : null}
            <button type="button" className="lv-btn lv-btn--danger lv-btn--block" disabled={!ready || busy} onClick={go} data-danger-go>
              {busy ? 'Working...' : c.go}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
