'use client';

// components/leagues/LeagueInviteCards.js - the in-app invite cards (league types, part 2; the locked
// LeagueInvite mock): a run-it-back invite ("<owner> started the <game> version...") with JOIN and
// "Not this time", and a crew's nudge (points at the game) with Play and "Not now". Shown at the top of
// Play and on the OLD league's page until answered or the game locks. Nothing here adds anybody except the
// reader's own JOIN tap (lib/leagues/leagueInvites.js answerInvite -> joinByInvite).

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { answerInviteAction } from '@/app/actions/leagueTypes';

// Two skins, one component: the league page has leaguesV1.css (lv-*); Play has not (its <main> is also .lv,
// which that sheet would restyle), so Play's cards wear a few lg-inv-* rules in app/games/lobbyV3.css.
const SKINS = {
  lv: { list: 'lv-list', card: 'lv-card lv-card--lead', k: 'lv-kicker', t: 'lv-card-name', b: 'lv-card-meta', err: 'lv-err', act: 'lv-actions', primary: 'lv-btn lv-btn--primary', quiet: 'lv-btn lv-btn--quiet', pad: { padding: 0 } },
  lg: { list: 'lg-inv-list', card: 'lg-inv', k: 'lg-inv-k', t: 'lg-inv-t', b: 'lg-inv-b', err: 'lg-inv-err', act: 'lg-inv-act', primary: 'lg-inv-btn lg-inv-btn--primary', quiet: 'lg-inv-btn', pad: {} },
};

function Card({ c, k }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [gone, setGone] = useState(false);
  if (gone) return null;

  async function answer(a) {
    setBusy(true); setErr(null);
    const res = await answerInviteAction(c.id, a).catch(() => ({ ok: false, reason: 'Could not do that' }));
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? 'Could not do that'); if (res?.status === 'expired') setGone(true); return; }
    if (a === 'join' && res.href) { router.push(res.href); }
    setGone(true);
    router.refresh();
  }

  return (
    <section className={k.card} data-invite={c.kind} data-invite-id={c.id} aria-label={c.headline}>
      <p className={k.k} style={k.pad}>{c.kind === 'nudge' ? 'Nudge' : 'Invite'} &middot; {c.gameName}</p>
      <div className={k.t}>{c.headline}</div>
      <p className={k.b}>{c.body}</p>
      {err ? <p className={k.err} role="alert">{err}</p> : null}
      <div className={k.act} style={k.pad}>
        {c.kind === 'run_back' ? (
          <button type="button" className={k.primary} disabled={busy} onClick={() => answer('join')} data-answer="join">Join</button>
        ) : (
          <Link className={k.primary} href={c.href} data-answer="play">Play</Link>
        )}
        <button type="button" className={k.quiet} disabled={busy} onClick={() => answer('decline')} data-answer="decline">
          {c.kind === 'run_back' ? 'Not this time' : 'Not now'}
        </button>
      </div>
    </section>
  );
}

export default function LeagueInviteCards({ cards = [], skin = 'lv' }) {
  if (!cards.length) return null;
  const k = SKINS[skin] ?? SKINS.lv;
  return (
    <div className={k.list} data-invite-cards style={skin === 'lv' ? { padding: '8px 0' } : undefined}>
      {cards.map((c) => <Card key={c.id} c={c} k={k} />)}
    </div>
  );
}
