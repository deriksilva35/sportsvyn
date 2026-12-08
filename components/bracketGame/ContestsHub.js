'use client';

// components/bracketGame/ContestsHub.js - THE GAME PAGE (join-first, mock Join1): the contests you can play The
// Bracket in. The Sportsvyn contest is one card you JOIN like any league - never automatic - and below it
// YOUR LEAGUES that play The Bracket, each with its own JOIN (or your state once you are in).
//
// The Sportsvyn JOIN for a reader with NO bracket makes 'My bracket' in that contest and opens the pick screen
// (one tap: "JOIN · FILL A BRACKET"); with brackets it goes to the pick-a-bracket step (/bracket/cfp/join?to=sportsvyn).
// A league's JOIN is that league's pick-a-bracket step (Join3). Signed out, every JOIN signs in first. The
// server decides everything (lib/bracketGame/placements.js); this only asks and shows its sentence.
//
// The navy head ("PICK ALL 11 PLAYOFF GAMES · Free · Locks ...") is the page's BracketHead (hubHead()).
// Props: signedIn, signinHref, canEdit, hasBrackets,
//   sportsvyn { entrants, used, cap }, leagues [{ id, name, crew, rulesLine, cap, entrants, used }], actions { enter }

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { contestActions } from './actions.js';
import { bracketHref } from '../../lib/bracketGame/hrefs.js';

export const JOIN_BASE = '/bracket/cfp/join';
export const leagueJoinHref = (id) => `${JOIN_BASE}?league=${id}`;
export const sportsvynJoinHref = `${JOIN_BASE}?to=sportsvyn`;
const n = (x) => Number(x ?? 0).toLocaleString('en-US');
/** The page head's words for the game page: { title, sub }. */
export const hubHead = (total, locksLabel) => ({ title: `PICK ALL ${total} PLAYOFF GAMES`, sub: locksLabel ? `Free · Locks ${locksLabel}` : 'Free' });
const brackets = (k) => `${k} bracket${k === 1 ? '' : 's'}`;

export default function ContestsHub({
  signedIn = false, signinHref = '/signin', canEdit = true, hasBrackets = false,
  sportsvyn = { entrants: 0, used: 0, cap: 5 }, leagues = [], actions = contestActions,
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const svIn = sportsvyn.used > 0;

  async function joinFresh() {
    if (busy) return;
    setBusy(true); setMsg(null);
    const r = await actions.enter({ leagueId: null, name: 'My bracket' }).catch(() => ({ ok: false, line: 'Could not join. Try again.' }));
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? 'Could not join. Try again.'); return; }
    router.push(bracketHref(r.entryId));
  }

  let svCta;
  if (!signedIn) svCta = <Link className="jf-cta" href={signinHref} data-join-sv="signin">JOIN · FILL A BRACKET</Link>;
  else if (!canEdit) svCta = null;
  else if (svIn) {
    svCta = sportsvyn.used < sportsvyn.cap
      ? <Link className="jf-cta jf-cta-2" href={sportsvynJoinHref} data-join-sv="more">ADD A BRACKET · {sportsvyn.used} OF {sportsvyn.cap}</Link>
      : null;
  } else if (hasBrackets) svCta = <Link className="jf-cta" href={sportsvynJoinHref} data-join-sv="pick">JOIN · FILL A BRACKET</Link>;
  else svCta = <button type="button" className="jf-cta" disabled={busy} onClick={joinFresh} data-join-sv="fresh">{busy ? 'JOINING...' : 'JOIN · FILL A BRACKET'}</button>;

  return (
    <div className="jf" data-contests-hub="1">
      <p className="jf-lbl">THE BIG ONE</p>
      <section className={`jf-sv${svIn ? ' in' : ''}`} data-contest="sportsvyn" aria-label="The Sportsvyn contest">
        <div className="jf-sv-top">
          <span className="jf-sv-nm">SPORTSVYN CONTEST</span>
          <span className="jf-count" data-entrants="1">{n(sportsvyn.entrants)} in</span>
        </div>
        <p className="jf-sv-line">Everyone on Sportsvyn, one public board. Up to {sportsvyn.cap} brackets.</p>
        {svIn ? <p className="jf-in" data-joined="sportsvyn">✓ You&rsquo;re in · {brackets(sportsvyn.used)} · <Link href="/bracket/cfp/board">Board</Link></p> : null}
        {svCta}
        {msg ? <p className="cf-err" role="alert">{msg}</p> : null}
      </section>

      <p className="jf-lbl">YOUR LEAGUES</p>
      <div className="jf-lgs">
        {leagues.map((l) => (
          <div key={l.id} className="jf-lg" data-contest={`league-${l.id}`}>
            <span className="jf-lg-txt">
              <b>{l.crew ? `${l.name} · Crew` : l.name}</b>
              <small>{n(l.entrants)} in · {l.rulesLine}</small>
            </span>
            {l.used > 0 ? (
              <Link className="jf-lg-state" href={`/bracket/cfp/board?league=${l.id}`} data-joined={`league-${l.id}`}>✓ {l.used} of {l.cap}</Link>
            ) : canEdit && signedIn ? (
              <Link className="jf-lg-join" href={leagueJoinHref(l.id)} data-join-league={l.id}>JOIN</Link>
            ) : null}
          </div>
        ))}
        {signedIn && !leagues.length ? <p className="jf-none">No leagues play The Bracket yet.</p> : null}
        <p className="jf-more"><Link href="/leagues/new">+ Start a league</Link> · <Link href="/leagues">Join with code</Link></p>
      </div>

      <p className="jf-foot">You&rsquo;re only in a contest you join. The Sportsvyn contest is one more contest, not automatic. Each league shows its own rules before you join.</p>
    </div>
  );
}
