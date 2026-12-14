'use client';

// components/bracketGame/BracketSwitcher.js - the pick screen's bracket switcher: the bracket being edited
// ("Chaos ▾"), a menu of the reader's brackets plus "+ New bracket", and rename / make primary (★) / delete
// for the current one. A player holds up to five brackets (migration 160); with one, the switcher still
// offers "+ New bracket". The server decides everything (lib/bracketGame/entries.js); this only asks, and
// shows its sentence. Names are checked here with the SAME function (names.js) so a typo costs no round trip.
//
// Props: brackets [{ id, name, primary, made, total }], currentId, max, view ('picks'|'bracket'|null),
// canEdit (before the lock; a placeholder with id null - no bracket filed yet - has no rename/delete/primary), actions { create, rename, remove, makePrimary } (a test passes stubs).

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { cleanBracketName, NAME_MAX } from '../../lib/bracketGame/names.js';
import { bracketHref } from '../../lib/bracketGame/hrefs.js';
import { bracketActions } from './actions.js';

export default function BracketSwitcher({ brackets = [], currentId = null, max = 5, view = null, canEdit = true, actions = bracketActions }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(null);          // null | 'new' | 'rename' | 'delete'
  const [name, setName] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const cur = brackets.find((b) => b.id === currentId) ?? brackets[0] ?? null;
  const full = brackets.length >= max;

  const begin = (m, text = '') => { setMode(m); setName(text); setMsg(null); setOpen(false); };
  const check = (text) => { const n = cleanBracketName(text); return n.ok ? null : n.line; };

  async function submit(e) {
    e?.preventDefault();
    if (busy) return;
    const bad = check(name);
    if (bad) { setMsg(bad); return; }
    setBusy(true); setMsg(null);
    const r = mode === 'new' ? await actions.create(name) : await actions.rename(cur.id, name);
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? 'Something went wrong. Try again.'); return; }
    setMode(null);
    if (mode === 'new') router.push(bracketHref(r.id, view));
    else router.refresh();
  }

  async function run(fn, then) {
    if (busy) return;
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? 'Something went wrong. Try again.'); return; }
    setMode(null);
    then(r);
  }

  if (!cur) return null;
  return (
    <section className="bk-sw" data-switcher="1" aria-label="Your brackets">
      <div className="bk-sw-row">
        <button type="button" className="bk-sw-btn" aria-haspopup="menu" aria-expanded={open} data-switcher-button="1" onClick={() => setOpen(!open)}>
          <span className="bk-sw-nm">{cur.name}</span>
          {cur.primary ? <span className="bk-sw-star" title="Primary bracket" aria-label="Primary bracket">★</span> : null}
          <span className="bk-sw-caret" aria-hidden="true">▾</span>
        </button>
        {canEdit ? (
          <button type="button" className="bk-sw-new" data-new-bracket="1" disabled={full} onClick={() => begin('new')}>
            {full ? `${brackets.length} of ${max}` : '+ New bracket'}
          </button>
        ) : null}
      </div>

      {open ? (
        <ul className="bk-sw-menu" role="menu" data-switcher-menu="1">
          {brackets.map((b) => (
            <li key={b.id} role="none">
              <Link role="menuitem" className="bk-sw-item" href={bracketHref(b.id, view)} aria-current={b.id === cur.id ? 'true' : undefined} data-bracket-id={b.id} onClick={() => setOpen(false)}>
                <span className="bk-sw-nm">{b.name}</span>
                {b.primary ? <span className="bk-sw-star" aria-label="Primary bracket">★</span> : null}
                <small>{b.made} of {b.total}</small>
              </Link>
            </li>
          ))}
          {canEdit && !full ? (
            <li role="none"><button type="button" role="menuitem" className="bk-sw-item bk-sw-add" onClick={() => begin('new')}>+ New bracket</button></li>
          ) : null}
          {canEdit && cur.id != null ? (
            <li role="none" className="bk-sw-manage" data-switcher-manage="1">
              <button type="button" role="menuitem" className="bk-sw-item" data-act="rename" onClick={() => begin('rename', cur.name)}>Rename {cur.name}</button>
              {!cur.primary ? (
                <button type="button" role="menuitem" className="bk-sw-item" data-act="primary" disabled={busy}
                  onClick={() => { setOpen(false); run(() => actions.makePrimary(cur.id), () => router.refresh()); }}>★ Make {cur.name} primary</button>
              ) : null}
              <button type="button" role="menuitem" className="bk-sw-item bad" data-act="delete" onClick={() => begin('delete')}>Delete {cur.name}</button>
            </li>
          ) : null}
        </ul>
      ) : null}

      {mode === 'new' || mode === 'rename' ? (
        <form className="bk-sw-sheet" data-name-sheet={mode} onSubmit={submit} noValidate>
          <label className="bk-lbl" htmlFor="bk-name">{mode === 'new' ? 'NAME YOUR NEW BRACKET' : 'RENAME THIS BRACKET'}</label>
          <input id="bk-name" className="bk-sw-in" type="text" value={name} autoFocus autoComplete="off" autoCapitalize="words"
            aria-invalid={msg ? 'true' : undefined} aria-describedby="bk-name-msg" data-name-input="1"
            onChange={(e) => { setName(e.target.value); setMsg(null); }} />
          <p className="bk-sw-count">{[...name.replace(/\s+/g, ' ').trim()].length} / {NAME_MAX}</p>
          {msg ? <p id="bk-name-msg" className="cf-err" role="alert" data-name-error="1">{msg}</p> : <p id="bk-name-msg" className="bk-hint">Up to {NAME_MAX} characters. Each of your brackets needs its own name.</p>}
          <div className="bk-sw-btns">
            <button type="button" className="bk-sw-act" onClick={() => setMode(null)}>Cancel</button>
            <button type="submit" className="bk-save bk-sw-go" disabled={busy} data-name-submit="1">{busy ? 'SAVING...' : mode === 'new' ? 'CREATE' : 'SAVE NAME'}</button>
          </div>
        </form>
      ) : null}

      {mode === 'delete' ? (
        <div className="bk-sw-sheet" data-delete-sheet="1" role="alertdialog" aria-label="Delete this bracket">
          <p className="bk-sw-ask">Delete <b>{cur.name}</b>? Its picks are gone.{cur.primary && brackets.length > 1 ? ' Your oldest other bracket becomes the primary.' : ''}</p>
          {msg ? <p className="cf-err" role="alert">{msg}</p> : null}
          <div className="bk-sw-btns">
            <button type="button" className="bk-sw-act" onClick={() => setMode(null)}>Keep it</button>
            <button type="button" className="bk-sw-act bad" data-delete-confirm="1" disabled={busy}
              onClick={() => run(() => actions.remove(cur.id), () => router.push(bracketHref(null, view)))}>Delete</button>
          </div>
        </div>
      ) : null}

      {!mode && msg ? <p className="cf-err" role="alert">{msg}</p> : null}
    </section>
  );
}
