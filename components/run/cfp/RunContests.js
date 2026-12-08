'use client';

// components/run/cfp/RunContests.js - JOIN-FIRST on Your six (mock docs/design/mocks/join-first/Join4): ONE SIX PER
// CONTEST PER ROUND.
//
//   RunContestBar   "CONTEST [Keeper league ▾]" - the contests this reader is in this round; picking one opens its six.
//                   Under it Part A's line, "In 2 contests · Manage ›", and its sheet: the Sportsvyn contest and each
//                   league / crew with a switch (ON = in this round; a league ON plays your Sportsvyn six when you are
//                   in the Sportsvyn contest, else its own six).
//   RunLinkSwitch   on a league: "Same six as my Sportsvyn contest". ON = the league plays the Sportsvyn six (edits
//                   follow); OFF = the league takes a copy now and keeps its own six and its own burned list.
//   RunCrewAsk      after the FIRST six of the season: "Also play this six in: [crews]", one switch per crew, all OFF.
//                   Asked once per device per season (localStorage); the same choice lives in Manage contests.
//   RunHub          a reader in no contest yet: the Sportsvyn contest (ENTER) and each league (JOIN). Nothing is entered
//                   until one is tapped.
// Every rule is the server's (lib/run/leagueSixes.js via app/actions/runCfp.js); these show its sentence.

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { enterRunContestAction, setRunLinkAction, changeRunContestsAction } from '@/app/actions/runCfp';
import { sixHref, joinHref, contestsLine, LINK_ON_LINE, LINK_OFF_LINE } from '../../../lib/run/contestView.js';

const FAILED = 'Could not save. Try again.';
const lgName = (l) => (l.crew ? `${l.name} · Crew` : l.name);

function Switch({ on, label, disabled = false, onChange, data }) {
  return (
    <button type="button" role="switch" aria-checked={on ? 'true' : 'false'} aria-label={label} disabled={disabled}
      className={`rj-sw${on ? ' on' : ''}`} onClick={() => onChange?.(!on)} {...data}>
      <span className="rj-knob" aria-hidden="true" />
    </button>
  );
}

/**
 * @param entered  [{ key, id, name, crew, linked }] - the contests this reader is in this round
 * @param current  the key on screen ('sportsvyn' | 'league-<id>')
 * @param leagues  [{ id, name, crew }] - every Run league / crew of the reader's (for Manage contests)
 */
export function RunContestBar({ base = '/run/cfp', contestId, entered = [], current = 'sportsvyn', leagues = [], inSportsvyn = false, canEdit = true, actions = { change: changeRunContestsAction } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const inIds = new Set(entered.filter((e) => e.id != null).map((e) => e.id));
  const hrefOf = (e) => sixHref(base, { league: e.id });

  const openSheet = () => { setSel(new Set(inIds)); setMsg(null); setOpen(true); };
  const toggle = (id) => { const s = new Set(sel); if (s.has(id)) s.delete(id); else s.add(id); setSel(s); setMsg(null); };
  async function save() {
    if (busy) return;
    const on = [...sel].filter((id) => !inIds.has(id));
    const off = [...inIds].filter((id) => !sel.has(id));
    if (!on.length && !off.length) { setOpen(false); return; }
    setBusy(true); setMsg(null);
    const r = await actions.change(contestId, { on, off }).catch(() => ({ ok: false, line: FAILED }));
    setBusy(false);
    // Refused: the switches go back to what is saved, with the server's line.
    if (!r?.ok) { setSel(new Set(inIds)); setMsg(r?.line ?? FAILED); return; }
    setOpen(false);
    // A league just taken out may be the one on screen: back to the default contest.
    if (off.some((id) => current === `league-${id}`)) router.push(base); else router.refresh();
  }

  return (
    <section className="rj-bar" data-run-contests={entered.length}>
      <label className="rj-pick">
        <span className="rj-lbl">CONTEST</span>
        <select className="rj-select" value={current} onChange={(e) => { const x = entered.find((c) => c.key === e.target.value); if (x) router.push(hrefOf(x)); }}
          data-contest-select={current}>
          {entered.map((e) => <option key={e.key} value={e.key}>{e.id == null ? 'Sportsvyn contest' : lgName(e)}</option>)}
        </select>
      </label>
      {canEdit ? (
        <button type="button" className="jf-line" data-contests-open="1" data-contests-line="1" onClick={openSheet}>{contestsLine(entered.length)}</button>
      ) : <p className="jf-line" data-contests-line="1">{contestsLine(entered.length)}</p>}
      {open ? (
        <div className="jf-sheet" role="dialog" aria-modal="false" aria-label="Contests" data-contests-sheet="edit">
          <div className="jf-grab" aria-hidden="true" />
          <p className="jf-h3">WHERE YOU PLAY THIS ROUND</p>
          <div className="rj-row" data-contest-box="sv">
            <span><b>Sportsvyn contest</b><small>{inSportsvyn ? 'You are in' : 'Free. The public board for everyone on Sportsvyn.'}</small></span>
            {inSportsvyn ? <span className="rj-in">IN</span> : <Link className="jf-lg-join" href={joinHref(base)} data-sv-enter="1">ENTER</Link>}
          </div>
          {leagues.map((l) => (
            <div key={l.id} className="rj-row" data-contest-box={l.id}>
              <span><b>{lgName(l)}</b><small>{sel.has(l.id) ? (inSportsvyn ? 'Plays your Sportsvyn six unless you switch it off' : 'Its own six') : 'Not playing this round'}</small></span>
              <Switch on={sel.has(l.id)} label={`Play in ${lgName(l)}`} onChange={() => toggle(l.id)} data={{ 'data-contest-switch': l.id }} />
            </div>
          ))}
          <p className="jf-note">Only the contests switched on count a six. Each keeps its own burned list.</p>
          {msg ? <p className="cf-err" role="alert" data-contests-error="1">{msg}</p> : null}
          <button type="button" className="jf-cta" disabled={busy} onClick={save} data-contests-apply="1">{busy ? 'SAVING...' : 'SAVE'}</button>
          <button type="button" className="jf-skip" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      ) : null}
    </section>
  );
}

/** "Same six as my Sportsvyn contest" (mock Join4). */
export function RunLinkSwitch({ contestId, leagueId, linked = true, inSportsvyn = false, canEdit = true, actions = { set: setRunLinkAction } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  // OPTIMISTIC: the switch moves on the tap. The server's answer either confirms it (router.refresh() brings the
  // page - the six, the burned line - in line) or rolls it back with the refusal line (game_started on a relink).
  const [shown, setShown] = useState(linked);
  const [seen, setSeen] = useState(linked);
  if (seen !== linked) { setSeen(linked); setShown(linked); } // a fresh server value wins
  async function flip(next) {
    if (busy) return;
    setBusy(true); setMsg(null); setShown(next);
    const r = await actions.set(contestId, leagueId, next).catch(() => ({ ok: false, line: FAILED }));
    setBusy(false);
    if (!r?.ok) { setShown(linked); setMsg(r?.line ?? FAILED); return; }
    router.refresh();
  }
  return (
    <section className="rj-link" data-link={shown ? 'on' : 'off'}>
      <div className="rj-link-top">
        <b>Same six as my Sportsvyn contest</b>
        <Switch on={shown && inSportsvyn} label="Same six as Sportsvyn" disabled={!canEdit || busy || !inSportsvyn} onChange={flip} data={{ 'data-link-switch': leagueId }} />
      </div>
      <p className="rj-link-l">{!inSportsvyn ? 'Enter the Sportsvyn contest to use the same six here.' : shown ? LINK_ON_LINE : LINK_OFF_LINE}</p>
      {msg ? <p className="cf-err" role="alert" data-link-error="1">{msg}</p> : null}
    </section>
  );
}

const noSub = () => () => {};
function askedBefore(key) {
  try { return window.localStorage?.getItem(key) === '1'; } catch (err) { console.error('[run] storage', err?.message); return false; }
}

/** The first-six crew sheet. crews: [{ id, name }]; askKey: localStorage key (once per device per season). */
export function RunCrewAsk({ contestId, crews = [], askKey, actions = { change: changeRunContestsAction } }) {
  const router = useRouter();
  const [closed, setClosed] = useState(false);
  // Asked once per device. useSyncExternalStore: the server snapshot (not asked) is the first client paint too, so
  // hydration agrees; the stored answer is read after it.
  const asked = useSyncExternalStore(noSub, () => askedBefore(askKey), () => false);
  const open = !closed && !asked;
  const [sel, setSel] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (!open || !crews.length) return null;
  const done = () => { try { window.localStorage?.setItem(askKey, '1'); } catch (err) { console.error('[run] storage', err?.message); } setClosed(true); };
  async function save() {
    if (busy) return;
    if (!sel.size) { done(); return; }
    setBusy(true); setMsg(null);
    const r = await actions.change(contestId, { on: [...sel], off: [] }).catch(() => ({ ok: false, line: FAILED }));
    setBusy(false);
    // Refused: the switches go back to what is saved (nothing), with the server's line.
    if (!r?.ok) { setSel(new Set()); setMsg(r?.line ?? FAILED); return; }
    done(); router.refresh();
  }
  return (
    <div className="jf-sheet rj-ask" role="dialog" aria-modal="false" aria-label="Also play this six in your crews?" data-crew-ask={crews.length}>
      <div className="jf-grab" aria-hidden="true" />
      <p className="jf-ok">✓ SAVED IN THE SPORTSVYN CONTEST</p>
      <p className="jf-h3">ALSO PLAY THIS SIX IN:</p>
      {crews.map((c) => (
        <div key={c.id} className="rj-row" data-crew-box={c.id}>
          <span><b>{c.name} · Crew</b><small>{sel.has(c.id) ? 'Plays your Sportsvyn six' : 'Not playing'}</small></span>
          <Switch on={sel.has(c.id)} label={`Play in ${c.name}`} onChange={() => { const s = new Set(sel); if (s.has(c.id)) s.delete(c.id); else s.add(c.id); setSel(s); }}
            data={{ 'data-crew-switch': c.id }} />
        </div>
      ))}
      <p className="jf-note">Nothing is added unless you switch it on. You can change it any time under Manage contests.</p>
      {msg ? <p className="cf-err" role="alert">{msg}</p> : null}
      <button type="button" className="jf-cta" disabled={busy} onClick={save} data-crew-apply="1">{busy ? 'SAVING...' : 'DONE'}</button>
    </div>
  );
}

/** A reader in no contest this round: the Sportsvyn contest and their leagues, each a deliberate tap. */
export function RunHub({ base = '/run/cfp', contestId = null, leagues = [], canEdit = true, signedIn = true, signinHref = '/signin', actions = { enter: enterRunContestAction } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function enterSv() {
    if (busy || contestId == null) return;
    setBusy(true); setMsg(null);
    const r = await actions.enter(contestId, {}).catch(() => ({ ok: false, line: FAILED }));
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? FAILED); return; }
    router.refresh();
  }
  return (
    <section className="jf" data-run-hub="1">
      <p className="jf-lbl">YOUR CONTESTS</p>
      <div className="jf-sv">
        <div className="jf-sv-top"><span className="jf-sv-nm">THE SPORTSVYN CONTEST</span></div>
        <p className="jf-sv-line">Free. The public board for everyone on Sportsvyn.</p>
        {!signedIn ? <Link className="jf-cta" href={signinHref}>SIGN IN TO PLAY</Link>
          : canEdit && contestId != null ? <button type="button" className="jf-cta" disabled={busy} onClick={enterSv} data-sv-enter="1">{busy ? 'ENTERING...' : 'ENTER · PICK YOUR SIX'}</button>
            : <p className="jf-none">Opens when the round does.</p>}
      </div>
      {leagues.length ? <p className="jf-lbl">YOUR LEAGUES</p> : null}
      {leagues.length ? (
        <div className="jf-lgs">
          {leagues.map((l) => (
            <div key={l.id} className="jf-lg" data-hub-league={l.id}>
              <span className="jf-lg-txt"><b>{lgName(l)}</b><small>Not playing this round</small></span>
              {canEdit ? <Link className="jf-lg-join" href={joinHref(base, l.id)}>JOIN</Link> : null}
            </div>
          ))}
        </div>
      ) : null}
      {msg ? <p className="cf-err" role="alert">{msg}</p> : null}
      <p className="jf-foot">One six per contest per round. Nothing is entered until you tap it.</p>
    </section>
  );
}
