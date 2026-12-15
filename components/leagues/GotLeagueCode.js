'use client';

// components/leagues/GotLeagueCode.js - "Got a league code?" (15 Dec, Derik): a code field + Join for a signed-in reader
// in no leagues, on /games and the CFP game pages (GotLeagueCodeGate decides who sees it). The join is the same
// joinLeagueAction as /leagues' "Join with code"; it lands where a join lands, with "You're in <league> ✓".
// Dismissible: × hides it on this device (localStorage, try/catch).

import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { joinLeagueAction } from '@/app/actions/leagues';
import { CODE_LENGTH, REFUSALS, cleanLeagueInput } from '@/lib/leagues/code';
import { withJoinedFlag } from '@/lib/leagues/joinedBanner';
import './gotCode.css';

export const GOT_CODE_DISMISS_KEY = 'sv_got_code_dismissed';
const EVT = 'sv:got-code-dismissed';
const subscribe = (on) => { window.addEventListener(EVT, on); window.addEventListener('storage', on); return () => { window.removeEventListener(EVT, on); window.removeEventListener('storage', on); }; };
function readDismissed() {
  try {
    return window.localStorage.getItem(GOT_CODE_DISMISS_KEY) === '1';
  } catch (e) {
    console.warn('[got-code] storage read', e?.message);
    return false;
  }
}

export default function GotLeagueCode() {
  const dismissed = useSyncExternalStore(subscribe, readDismissed, () => true);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const router = useRouter();
  if (dismissed) return null;

  function dismiss() {
    try {
      window.localStorage.setItem(GOT_CODE_DISMISS_KEY, '1');
    } catch (e) {
      console.warn('[got-code] storage write', e?.message);
    }
    window.dispatchEvent(new Event(EVT));
  }

  async function join(e) {
    e.preventDefault();
    setErr(null);
    if (code.length !== CODE_LENGTH) { setErr(REFUSALS.not_a_code); return; }
    setBusy(true);
    const fd = new FormData();
    fd.set('code', code);
    const res = await joinLeagueAction(fd).catch((x) => { console.error('[got-code] join', x?.message); return { ok: false, reason: REFUSALS.failed }; });
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? REFUSALS.failed); return; }
    router.push(withJoinedFlag(res.landHref ?? `/leagues/${res.leagueId}`, res.leagueId));
  }

  return (
    <section className="glc" aria-label="Got a league code?" data-got-league-code>
      <div className="glc-top">
        <span className="glc-h">Got a league code?</span>
        <button type="button" className="glc-x" aria-label="Dismiss" onClick={dismiss} data-got-code-dismiss>&times;</button>
      </div>
      <form className="glc-row" onSubmit={join}>
        <input className="glc-in" value={code} aria-label="League code" placeholder="ABC234" maxLength={CODE_LENGTH}
          autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          onChange={(e) => { setCode(cleanLeagueInput(e.target.value)); if (err) setErr(null); }} />
        <button type="submit" className="glc-go" disabled={busy}>{busy ? 'Joining…' : 'Join'}</button>
      </form>
      {err ? <p className="glc-err" role="alert">{err}</p> : null}
    </section>
  );
}
