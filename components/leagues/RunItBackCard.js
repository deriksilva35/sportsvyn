'use client';

// components/leagues/RunItBackCard.js - the OWNER's RUN IT BACK card on the league page (locked
// LeagueRunBack mock). Shows when the league's game is final (with the final's top rows) and whenever
// another game is open that the league is not in. RUN IT BACK makes a NEW league (same name, the open
// game, scope 'league') and invites every other member; nobody is added. "Make it a crew instead" flips
// THIS league to a crew. The old league is otherwise untouched.

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { runItBackAction, setLeagueScopeAction } from '@/app/actions/leagueTypes';

export default function RunItBackCard({ leagueId, leagueName, gameName, targetKey, targetName, targetShort, targetVersion, lockLabel, others, final = false, rows = [], memberCount = 0, champion = null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [made, setMade] = useState(null);

  async function back() {
    setBusy(true); setErr(null);
    const res = await runItBackAction(leagueId, targetKey).catch(() => ({ ok: false, reason: 'Could not run it back' }));
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? 'Could not run it back'); return; }
    setMade(res);
    router.refresh();
  }
  async function crew() {
    setBusy(true); setErr(null);
    const res = await setLeagueScopeAction(leagueId, 'crew').catch(() => ({ ok: false, reason: 'Could not change the type' }));
    setBusy(false);
    if (!res?.ok) { setErr(res?.reason ?? 'Could not change the type'); return; }
    router.refresh();
  }

  if (made) {
    return (
      <section className="lv-card" data-run-back-made={made.leagueId} aria-label="Run it back">
        <div className="lv-card-name">{leagueName} is running it back</div>
        <p className="lv-card-meta">
          {made.invites === 0 ? 'Nobody else is in the league, so no invites went out.' : `${made.invites} ${made.invites === 1 ? 'invite' : 'invites'} sent. Only the ones who tap join are in.`}
        </p>
        <Link className="lv-btn lv-btn--primary" href={`/leagues/${made.leagueId}?invite=1`}>Open {targetShort}</Link>
      </section>
    );
  }

  return (
    <div className="lv-list" data-run-back>
      {final ? (
        <section className="lv-card" aria-label="Final" data-final>
          <div className="lv-card-top"><span className="lv-kicker" style={{ padding: 0 }}>{gameName}</span><span className="lv-chip">Final</span></div>
          <div className="lv-card-name">{leagueName}</div>
          <p className="lv-card-meta">{memberCount} players{champion ? ` · champion ${champion}` : ''}</p>
          {rows.map((r) => (
            <div className="lh-row" key={r.rank + r.name}>
              <span className="lh-rank">{r.rank}</span>
              <span className="lh-who"><span className="lh-name"><span className="lh-handle">{r.name}</span></span></span>
              <span className="lh-total">{r.total}</span>
            </div>
          ))}
        </section>
      ) : null}
      <section className="lv-card lv-card--lead" aria-label="Run it back">
        <p className="lv-kicker" style={{ padding: 0 }}>Next up &middot; {targetVersion}{lockLabel ? ` · Locks ${lockLabel}` : ''}</p>
        <div className="lv-card-name">Run it back</div>
        <p className="lv-card-meta">
          Start {leagueName} for {targetName}. {others > 0 ? `${others === 1 ? 'The other member gets' : `All ${others} members get`} an invite. Only the ones who tap join are in.` : 'Nobody else is in the league yet.'}
        </p>
        {err ? <p className="lv-err" role="alert">{err}</p> : null}
        <button type="button" className="lv-btn lv-btn--primary lv-btn--block" disabled={busy} onClick={back} data-run-it-back>
          Run it back &middot; {targetShort}
        </button>
        <button type="button" className="lv-btn lv-btn--quiet lv-btn--block" disabled={busy} onClick={crew} data-make-crew>
          Make it a crew instead (every game)
        </button>
      </section>
    </div>
  );
}
