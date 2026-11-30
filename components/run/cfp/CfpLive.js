// components/run/cfp/CfpLive.js - screen 5, the live round: rank, name,
// "N playing · N to go", round points, and a LINEUP button that opens that
// entry's five with each player's live line and points. PURE - the LINEUP is a
// <details>, so it opens without a client bundle.
//
// IT DRAWS ONLY WHAT IT IS GIVEN. Rows come from lib/run/cfpView.js
// liveRowsFrom(), whose maskSlot() leaves another reader's not-yet-kicked-off
// pick out of the object entirely - a hidden slot carries no name, team or id
// to print, so this reads "Locked in" because it has nothing else.

export default function CfpLive({ rows = [], roundLabel = null }) {
  return (
    <>
      <div className="cf-sec"><h2>{roundLabel ?? 'This round'}</h2><small>{rows.length} playing</small></div>
      <div className="cf-card" data-live-rows={rows.length}>
        {rows.length ? rows.map((r) => (
          <div key={r.userId} className={`cf-lv${r.you ? ' you' : ''}`} data-user={r.userId} data-rank={r.rank}>
            <details>
              <summary className="cf-lv-row">
                <span className="n">{r.rank}</span>
                <span className="h">
                  <b>{r.you ? 'you' : r.handle}{r.house ? <small style={{ display: 'inline' }}> · house</small> : null}</b>
                  <small>{r.playing} playing · {r.toGo} to go</small>
                </span>
                <span className="p">{r.points}</span>
                <span className="cf-lu">LINEUP</span>
              </summary>
              <div className="cf-lv-five">
                {r.slots.map((s) => (
                  <div key={s.slot} className="cf-slot" data-slot={s.slot} data-state={s.state}>
                    <span className="cf-pos">{s.label}</span>
                    {s.hidden ? (
                      <div className="cf-who"><b className="cf-hidden">Locked in</b></div>
                    ) : s.state === 'empty' ? (
                      <div className="cf-who"><b className="cf-hidden">Empty</b></div>
                    ) : (
                      <div className="cf-who">
                        <b>{s.name}{s.live ? <span className="cf-badge live">LIVE</span> : null}</b>
                        <small>{[s.team, s.line].filter(Boolean).join(' · ') || (s.started ? 'no stats yet' : 'yet to kick off')}</small>
                      </div>
                    )}
                    <span className="cf-pts">{s.hidden || s.points == null ? '' : s.points}</span>
                  </div>
                ))}
              </div>
            </details>
          </div>
        )) : <p className="cf-none">Nobody has a five in this round yet.</p>}
      </div>
      <p className="cf-note">A pick stays &quot;Locked in&quot; until his team kicks off. Points marked LIVE can still move until the final stats land.</p>
    </>
  );
}
