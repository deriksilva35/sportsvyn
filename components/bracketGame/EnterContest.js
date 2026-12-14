'use client';

// components/bracketGame/EnterContest.js - PICK YOUR BRACKET FOR THIS CONTEST (join-first, mock Join3). The step a
// league join lands on (/bracket/cfp/join?league=<id>), and the game page's JOIN for a league or - with brackets
// already made - for the Sportsvyn contest (?to=sportsvyn).
//
//   use one I have   (name, made of total, champ) - a bracket already in this contest is not offered
//   make a new one   (name it, then pick the games)
//   league only:     every league entry also counts in the Sportsvyn contest (14 Dec, reversing the 7 Dec yes/no):
//                    one line, "Counts on the Sportsvyn board too · earns coins" - or, when the Sportsvyn contest
//                    is full for a bracket that is not in it, the line that says it counts in the league only.
//   CONTINUE         -> the pick screen for that bracket
//
// The caps and every rule are the server's (lib/bracketGame/placements.js enterContest); this shows its sentence.
// Props: target { kind: 'league' | 'sportsvyn', id, name, rulesLine, cap, used, sv: { cap, used } }, joined (came from a league join:
//   "✓ YOU'RE IN"), brackets [{ id, name, made, total, champ, inSportsvyn, leagueIds }], total, actions { enter }

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { contestActions } from './actions.js';
import { cleanBracketName, NAME_MAX } from '../../lib/bracketGame/names.js';
import { bracketHref } from '../../lib/bracketGame/hrefs.js';
import { COUNTS_LINE, svFullLine } from '../../lib/bracketGame/lines.js';

export default function EnterContest({ target, joined = true, brackets = [], total = 11, actions = contestActions }) {
  const router = useRouter();
  const league = target.kind === 'league';
  const here = (b) => (league ? b.leagueIds?.includes(target.id) : b.inSportsvyn);
  const offer = brackets.filter((b) => !here(b));
  const full = target.used >= target.cap;
  const [choice, setChoice] = useState(offer.length ? null : 'new');
  const [name, setName] = useState(brackets.length ? '' : 'My bracket');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const picked = offer.find((b) => b.id === choice) ?? null;
  // a bracket that is not in the Sportsvyn contest yet goes there too - if the player has room
  const svFull = league && target.sv && target.sv.used >= target.sv.cap && (choice === 'new' || (picked && !picked.inSportsvyn));

  async function go() {
    if (busy) return;
    if (choice == null) { setMsg('Pick a bracket, or make a new one.'); return; }
    if (choice === 'new') { const n = cleanBracketName(name); if (!n.ok) { setMsg(n.line); return; } }
    setBusy(true); setMsg(null);
    const r = await actions.enter({
      leagueId: league ? target.id : null,
      entryId: choice === 'new' ? null : choice,
      name: choice === 'new' ? name : null,
    }).catch(() => ({ ok: false, line: 'Could not join. Try again.' }));
    setBusy(false);
    if (!r?.ok) { setMsg(r?.line ?? 'Could not join. Try again.'); return; }
    router.push(bracketHref(r.entryId));
  }

  return (
    <div className="jf jf-enter" data-enter-contest={league ? `league-${target.id}` : 'sportsvyn'}>
      <div className="jf-enter-hd">
        {joined ? <p className="jf-ok">✓ YOU&rsquo;RE IN</p> : null}
        <h1 className="jf-h2">{String(target.name).toUpperCase()}</h1>
        <p className="jf-sub2">{league ? `NCAA Bracket Challenge · ${target.rulesLine}` : `Everyone on Sportsvyn, one public board. Up to ${target.cap} brackets.`}</p>
      </div>

      {full ? (
        <p className="jf-full" data-full="1">You have {target.used} of {target.cap} bracket{target.cap === 1 ? '' : 's'} in this contest - its limit.</p>
      ) : (
        <>
          <p className="jf-lbl jf-lbl-ink">PICK YOUR BRACKET FOR THIS {league ? 'LEAGUE' : 'CONTEST'}</p>
          <div className="jf-opts" role="radiogroup" aria-label="Your bracket">
            {offer.map((b) => (
              <label key={b.id} className={`jf-opt${choice === b.id ? ' on' : ''}`} data-use={b.id}>
                <input type="radio" name="jf-b" checked={choice === b.id} onChange={() => { setChoice(b.id); setMsg(null); }} />
                <span><b>Use one I have: {b.name}</b><small>{b.made} of {b.total ?? total}{b.champ ? ` · champ ${b.champ}` : ''}</small></span>
              </label>
            ))}
            <label className={`jf-opt${choice === 'new' ? ' on' : ''}`} data-use="new">
              <input type="radio" name="jf-b" checked={choice === 'new'} onChange={() => { setChoice('new'); setMsg(null); }} />
              <span><b>Make a new one</b><small>Name it, then pick {total} games</small></span>
            </label>
            {choice === 'new' ? (
              <div className="jf-name">
                <label className="bk-lbl" htmlFor="jf-name">NAME IT</label>
                <input id="jf-name" className="bk-sw-in" type="text" value={name} autoComplete="off" autoCapitalize="words" maxLength={NAME_MAX + 10}
                  data-new-name="1" onChange={(e) => { setName(e.target.value); setMsg(null); }} />
              </div>
            ) : null}
          </div>

          {league ? (svFull
            ? <p className="jf-full" data-sv-full="1">{svFullLine(target.sv.cap)}</p>
            : <p className="jf-counts jf-foot" data-counts-line="1">{COUNTS_LINE}</p>) : null}

          {msg ? <p className="cf-err" role="alert" data-enter-error="1">{msg}</p> : null}
          <button type="button" className="jf-cta jf-go" disabled={busy} onClick={go} data-continue="1">{busy ? 'SAVING...' : 'CONTINUE'}</button>
        </>
      )}
      {league ? <p className="jf-foot">You can change where a bracket plays any time before the lock.</p> : null}
    </div>
  );
}
