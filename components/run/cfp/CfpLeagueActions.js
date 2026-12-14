'use client';

// components/run/cfp/CfpLeagueActions.js - the two league actions at the END of the
// board's chip row: "+ Start a league" (a sheet: name, Create, then the invite link
// and six-character code with Share) and "Join with code" (a sheet: the code, then
// the league's own board). Both write through the existing league spine
// (app/actions/runLeague.js -> lib/leagues/core.js). Signed out, the chips are links
// to sign-in and no sheet opens.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createRunLeagueAction, joinRunLeagueAction } from '@/app/actions/runLeague';
import { cleanLeagueInput, normalizeLeagueCode, REFUSALS } from '@/lib/leagues/code';
import { validateLeagueName } from '@/lib/leagues/name';
import { inviteUrl, shareInvite } from '@/lib/leagues/shareInvite';
import { scopeOptions, gameName, gameVersion, CREATE_FOOT } from '@/lib/leagues/leagueType';

function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="cf-scrim" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cf-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="cf-sheet-hd"><h2>{title}</h2><button type="button" className="cf-x" onClick={onClose}>Done</button></div>
        {children}
      </div>
    </div>
  );
}

function StartSheet({ sport, onClose }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [made, setMade] = useState(null);
  const [note, setNote] = useState(null);
  // LEAGUE (just this game, the default) or CREW (every game) - lib/leagues/leagueType.js, the locked mock's words.
  const [scope, setScope] = useState('league');
  const options = scopeOptions({ name: gameName('run', sport), board: `the ${gameVersion('run', sport)} board` });

  async function create(e) {
    e.preventDefault();
    const v = validateLeagueName(name);
    if (!v.ok) { setErr(v.reason); return; }
    setBusy(true); setErr(null);
    const res = await createRunLeagueAction(sport, v.name, scope).catch(() => ({ ok: false, reason: 'Could not create the league' }));
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? 'Could not create the league'); return; }
    setMade({ name: v.name, code: res.joinCode, token: res.inviteToken, id: res.leagueId });
    router.refresh();
  }
  async function share() {
    const r = await shareInvite({ url: inviteUrl(made.token || made.code), title: `Join ${made.name} on Sportsvyn` });
    if (r) { setNote(r === 'copied' ? 'Link copied' : 'Shared'); setTimeout(() => setNote(null), 1800); }
  }

  return (
    <Sheet title={made ? `${made.name} is live` : 'Start a league'} onClose={onClose}>
      {made ? (
        <div data-made={made.id}>
          <p className="cf-note">You are the commissioner. Send friends the link or the code - they score from the round they join.</p>
          <div className="cf-linkbox" data-invite-link={inviteUrl(made.token || made.code)}>{inviteUrl(made.token || made.code).replace(/^https:\/\//, '')}</div>
          <div className="cf-code" data-invite-code={made.code}>{made.code}</div>
          <button type="button" className="cf-btn wide" onClick={share} data-share>Share</button>
          {note ? <p className="cf-note" role="status">{note}</p> : null}
        </div>
      ) : (
        <form onSubmit={create}>
          <label className="cf-lbl" htmlFor="cf-league-name">League name</label>
          <input id="cf-league-name" className="cf-input" value={name} maxLength={40} autoComplete="off"
            onChange={(e) => setName(e.target.value)} placeholder="Silva Family" />
          <div role="radiogroup" aria-label="Who is it for?" data-scope-group>
            <span className="cf-lbl">Who is it for?</span>
            {options.map((o) => (
              <div key={o.key}>
                <label className="cf-lbl">
                  <input type="radio" name="scope" value={o.key} checked={scope === o.key} onChange={() => setScope(o.key)} data-scope={o.key} /> {o.title}
                </label>
                <p className="cf-note">{o.body}</p>
              </div>
            ))}
          </div>
          {err ? <p className="cf-err" role="alert">{err}</p> : null}
          <button type="submit" className="cf-btn wide" disabled={busy}>{busy ? 'Creating' : 'Create league'}</button>
          <p className="cf-note">{CREATE_FOOT}</p>
        </form>
      )}
    </Sheet>
  );
}

function JoinSheet({ sport, onClose }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function join(e) {
    e.preventDefault();
    const c = normalizeLeagueCode(code);
    if (!c) { setErr(REFUSALS.not_a_code); return; }
    setBusy(true); setErr(null);
    const res = await joinRunLeagueAction(sport, c).catch(() => ({ ok: false, reason: REFUSALS.failed }));
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? REFUSALS.failed); return; }
    router.push(res.href);
    router.refresh();
    onClose();
  }

  return (
    <Sheet title="Join with code" onClose={onClose}>
      <form onSubmit={join}>
        <label className="cf-lbl" htmlFor="cf-league-code">Six-character code</label>
        <input id="cf-league-code" className="cf-input cf-codein" value={code} inputMode="text" autoCapitalize="characters"
          autoComplete="off" maxLength={12} onChange={(e) => setCode(cleanLeagueInput(e.target.value))} placeholder="ABC234" />
        {err ? <p className="cf-err" role="alert">{err}</p> : null}
        <button type="submit" className="cf-btn wide" disabled={busy}>{busy ? 'Joining' : 'Join'}</button>
      </form>
    </Sheet>
  );
}

/** Fragment of two chips, rendered LAST inside .cf-chips. */
export default function CfpLeagueActions({ sport, signedIn = false, signinHref = '/signin', variant = 'line' }) {
  const [sheet, setSheet] = useState(null);
  if (variant === 'buttons') {
    // THE BOARDS CONTROL's two buttons (components/boards/BoardsControl.js): 44px, "+ Start" and "Join".
    const close = () => setSheet(null);
    return (
      <>
        {signedIn ? (
          <>
            <button type="button" className="bc-btn" data-action="start" onClick={() => setSheet('start')}>+ Start</button>
            <button type="button" className="bc-btn" data-action="join" onClick={() => setSheet('join')}>Join</button>
          </>
        ) : (
          <>
            <Link className="bc-btn" href={signinHref} data-action="start">+ Start</Link>
            <Link className="bc-btn" href={signinHref} data-action="join">Join</Link>
          </>
        )}
        {sheet === 'start' ? <StartSheet sport={sport} onClose={close} /> : null}
        {sheet === 'join' ? <JoinSheet sport={sport} onClose={close} /> : null}
      </>
    );
  }
  if (!signedIn) {
    return (
      <p className="cf-acts">
        <Link className="cf-act" href={signinHref} data-action="start">+ Start a league</Link>
        <span aria-hidden="true"> · </span>
        <Link className="cf-act" href={signinHref} data-action="join">Join with code</Link>
      </p>
    );
  }
  const close = () => setSheet(null);
  return (
    <>
      <p className="cf-acts">
        <button type="button" className="cf-act" data-action="start" onClick={() => setSheet('start')}>+ Start a league</button>
        <span aria-hidden="true"> · </span>
        <button type="button" className="cf-act" data-action="join" onClick={() => setSheet('join')}>Join with code</button>
      </p>
      {sheet === 'start' ? <StartSheet sport={sport} onClose={close} /> : null}
      {sheet === 'join' ? <JoinSheet sport={sport} onClose={close} /> : null}
    </>
  );
}
