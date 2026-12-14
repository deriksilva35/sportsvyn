'use client';

// components/leagues/InviteEmailButtons.js - the owner's two invite tools on the league settings page:
//   "Send me the invite email"  re-sends the email to the owner (3 a day per league, lib/leagues/inviteEmailSend.js)
//   "Copy invite text"          the same words as plain text, for texting; the clipboard write is in a try/catch,
//                               and when it fails the text is shown selected so it can be copied by hand.
// Both are server actions that re-check owner on the row; this only asks.

import { useRef, useState } from 'react';
import { resendInviteEmailAction, inviteTextAction } from '@/app/actions/leagues';

export default function InviteEmailButtons({ leagueId }) {
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [fallback, setFallback] = useState(null);
  const area = useRef(null);

  async function send() {
    if (busy) return;
    setBusy('send'); setNote(null); setFallback(null);
    const res = await resendInviteEmailAction(leagueId).catch(() => ({ ok: false, reason: 'That did not go through - try again' }));
    setBusy(null);
    setNote(res.ok ? 'Sent. Check your inbox.' : res.reason);
  }

  async function copy() {
    if (busy) return;
    setBusy('copy'); setNote(null); setFallback(null);
    const res = await inviteTextAction(leagueId).catch(() => ({ ok: false, reason: 'That did not go through - try again' }));
    setBusy(null);
    if (!res.ok) { setNote(res.reason); return; }
    try {
      await navigator.clipboard.writeText(res.text);
      setNote('Invite text copied');
    } catch (e) {
      console.warn('[invite-text] clipboard write failed', e?.message);
      setFallback(res.text);
      setNote('Select the text below and copy it');
      setTimeout(() => { area.current?.focus(); area.current?.select(); }, 0);
    }
  }

  return (
    <>
      <div className="lv-card-top" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="lv-btn" data-invite-send="1" disabled={busy != null} onClick={send}>
          {busy === 'send' ? 'Sending...' : 'Send me the invite email'}
        </button>
        <button type="button" className="lv-btn" data-invite-copy="1" disabled={busy != null} onClick={copy}>
          {busy === 'copy' ? 'Copying...' : 'Copy invite text'}
        </button>
      </div>
      {note && <p className="lv-note" role="status" data-invite-note="1">{note}</p>}
      {fallback && (
        <textarea ref={area} readOnly value={fallback} rows={10} data-invite-fallback="1" aria-label="Invite text"
          style={{ width: '100%', font: 'inherit', fontSize: 13, color: 'var(--tok-ink, inherit)', background: 'transparent', border: '1px solid var(--tok-line)', borderRadius: 6, padding: 8, boxSizing: 'border-box' }} />
      )}
    </>
  );
}
