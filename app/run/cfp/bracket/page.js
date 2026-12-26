/**
 * /run/cfp/bracket?round=<first_round|quarterfinal|semifinal|final> - The Run · CFP, the Bracket tab.
 *
 * WHO PLAYS EACH ROUND, read-only: the stored seeds laid on the CFP shape with the real results on top
 * (lib/run/cfpBracket.js). Nothing is stored for it, so it draws before Rd 1 exists. The dot marks a club the
 * reader has a player on in the round in view (their six for that round, when it has been opened); tapping a
 * club opens the picker filtered to it. Same gate as every /run/cfp page.
 */

import { previewSetOf } from '@/lib/run/previewSet';
import Link from 'next/link';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import CfpHead, { RoundStrip } from '@/components/run/cfp/CfpHead';
import BracketResults from '@/components/bracketGame/BracketResults';
import { cfpShape } from '@/lib/bracketGame/shape';
import { runView } from '@/lib/run/entry';
import { cfpStripFor, openRoundContests } from '@/lib/run/cfp';
import { readBracketModel, roundStripText, roundName } from '@/lib/run/cfpBracket';
import { lineupOfView, CFP_SPORT } from '@/lib/run/cfpView';
import { runSport, seasonNowFor } from '@/lib/run/sports';
import { screenOf } from '@/lib/run/footballScreens';
import { sixHref } from '@/lib/run/contestView';
import { cfpGate } from '../gate';
import { runContests } from '../contests';
import '../cfp.css';
import '../bracketTab.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Bracket · The Run · CFP - Sportsvyn' };

export default async function CfpBracketPage({ searchParams }) {
  const sport = CFP_SPORT;
  const miss = (what, v) => (e) => { console.error(`[run bracket] ${what}`, e?.message); return v; };
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const spec = runSport(sport);
  const g = await cfpGate(`${sc.base}/bracket`, { sport });
  const now = new Date();
  const season = g.season ?? seasonNowFor(sport, now);
  const [read, strip, rounds] = await Promise.all([
    readBracketModel(season, { tz: g.tz }).catch(miss('read', null)),
    cfpStripFor(g.contest, { season, tz: g.tz ?? undefined, sport }).catch(miss('strip', [])),
    g.contest ? openRoundContests(g.contest.season_year, { sport, preview: g.preview, previewSet: previewSetOf(g.contest), now }).catch(miss('rounds', [])) : [],
  ]);
  const model = read?.model ?? null;
  // THE ROUND IN VIEW: ?round= if it is one of the four, else the Run round in play, else the bracket's own live round.
  const asked = spec.rounds.includes(String(q.round)) ? String(q.round) : null;
  const selected = asked ?? g.contest?.meta?.round ?? model?.rounds.find((r) => r.state === 'on')?.key ?? spec.rounds[0];
  // THE READER'S SIX FOR THAT ROUND (their league's, when ?league= names one): the clubs that get a dot.
  const roundContest = rounds.find((r) => r.round === selected)?.contest ?? (g.contest?.meta?.round === selected ? g.contest : null);
  const jf = await runContests(g.uid, g.contest, sport, q.league).catch(miss('contests', { leagueId: null }));
  const view = roundContest && g.uid != null ? await runView(g.uid, roundContest, { now, withPool: false, leagueId: jf.leagueId }).catch(miss('six', null)) : null;
  const mine = [...new Set(Object.values(view ? lineupOfView(view) : {}).map((p) => Number(p.teamId)).filter(Number.isFinite))];
  const text = model ? roundStripText(model, selected) : null;
  const hrefFor = (round) => `${sc.base}/bracket?round=${round}${jf.leagueId != null ? `&league=${jf.leagueId}` : ''}`;
  const teamHref = (teamId) => `${sixHref(sc.base, { path: '/pick', league: jf.leagueId })}${jf.leagueId != null ? '&' : '?'}team=${teamId}`;

  return (
    <div className="cfp" data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="bracket" title="Bracket" preview={g.preview} practice={g.practice} sport={sport} sub="Who plays each round, and who is out." />
        <RoundStrip strip={strip} hrefFor={hrefFor} selected={selected} />
        {model ? (
          <>
            <p className="cf-note br-line" data-bracket-line="1"><b>{text?.text}</b></p>
            <p className="cf-note br-legend" data-legend="1">
              <i className="br-dot" aria-hidden="true" /> a player in your six for {roundName(selected)}{mine.length ? '' : roundContest ? ' (none yet)' : ' (the round has not opened)'} · tap a team to see its players
            </p>
            <BracketResults shape={cfpShape()} rounds={model.rounds} byes={model.byes} mine={mine} hrefFor={teamHref} selected={selected} />
          </>
        ) : (
          <div className="cf-card" data-bracket-empty="1" style={{ padding: 14 }}>
            <p className="cf-note" style={{ margin: 0 }}>The bracket fills in once the committee&rsquo;s twelve seeds are in. <Link href={sc.base}>&#8249; Your six</Link></p>
          </div>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
