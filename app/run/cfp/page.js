/**
 * /run/cfp - The Run · CFP, screen 1: your six.
 *
 * GATED (app/run/cfp/gate.js): RUN_CFP=on opens it to everyone; otherwise the
 * admin account, or a house persona on a preview round, and a 404 for anyone
 * else. NEVER A 404 FOR "NO ROUND YET" once let in: the strip and the empty
 * six say when it opens.
 *
 * JOIN-FIRST (migration 162, mock Join4): ONE SIX PER CONTEST PER ROUND. ?league=<id> shows that league's six (a
 * league the reader has not joined goes to its Join step); else the Sportsvyn six when they are in it; else their
 * first league; else the contests hub (nothing is entered by opening a page). Without 162 it is today's screen.
 */

import { resolveShellMode, simViewport } from '@/lib/shell/shell';
import GotLeagueCodeGate from '@/components/leagues/GotLeagueCodeGate';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { runView } from '@/lib/run/entry';
import { runBoardOptions } from '@/lib/run/boardRanks';
import { cfpStripFor, burnedList } from '@/lib/run/cfp';
import { readBracketModel, roundStripText } from '@/lib/run/cfpBracket';
import { fiveSlots, cfpShort, roundTitle, CFP_SPORT } from '@/lib/run/cfpView';
import { runSport, seasonNowFor } from '@/lib/run/sports';
import { previewSetOf } from '@/lib/run/previewSet';
import { screenOf } from '@/lib/run/footballScreens';
import CfpHead from '@/components/run/cfp/CfpHead';
import CfpFive from '@/components/run/cfp/CfpFive';
import { joinedLeague } from '@/lib/leagues/gameHeadline';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { RunContestBar, RunLinkSwitch, RunCrewAsk, RunHub } from '@/components/run/cfp/RunContests';
import { joinHref, ONE_SIX_LINE } from '@/lib/run/contestView';
import { cfpGate } from './gate';
import { runContests, crewAsk } from './contests';
import { resolveBoard } from '@/lib/leagues/boardScope';
import { cookies } from 'next/headers';
import { boardCookieName } from '@/lib/boards/defaultBoard';
import './cfp.css';
import './boards.css';
import '../../bracket/cfp/join.css';
import './runjoin.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The Run · CFP - Sportsvyn' };

// `sport` is how /run/nfl renders these same screens (app/run/nfl/*); Next passes
// only { params, searchParams }, so the CFP route is the default.

// Shell mode opts into viewport-fit:cover so the safe-area insets resolve (15 Dec, the Duo); the web keeps the root viewport.
export async function generateViewport() {
  return simViewport(await resolveShellMode());
}

export default async function CfpFivePage({ searchParams, sport = CFP_SPORT } = {}) {
  const q = (await searchParams) ?? {};
  const sc = screenOf(sport);
  const g = await cfpGate(sc.base, { sport });
  const now = new Date();
  const contest = g.contest;
  // THE DEFAULT BOARD (15 Dec): the link, else the remembered choice, else the newest private league, else Sportsvyn.
  // A DEFAULT never sends the reader to a join step: if they have no six in that league this round, Sportsvyn it is.
  const choice = await resolveBoard(g.uid, q.league ?? null, { game: 'run', sport, remembered: (await cookies()).get(boardCookieName('run', sport))?.value });
  let jf = await runContests(g.uid, contest, sport, choice.param, choice.leagues);
  if (jf.pick?.kind === 'join' && choice.source !== 'link') jf = await runContests(g.uid, contest, sport, null, choice.leagues);
  if (jf.pick?.kind === 'join') redirect(joinHref(sc.base, jf.pick.leagueId));
  // An OWN league six reads its own burn; a linked one (and the Sportsvyn six) the Sportsvyn burn.
  const leagueId = jf.leagueId;
  const ownLeague = leagueId != null && jf.linked === false ? leagueId : null;
  const [view, strip, burned, bracket] = await Promise.all([
    contest ? runView(g.uid, contest, { now, leagueId }).catch(() => null) : null,
    cfpStripFor(contest, { season: g.season ?? seasonNowFor(sport, now), tz: g.tz ?? undefined, sport }).catch(() => []),
    burnedList(g.uid, contest, { now, leagueId: ownLeague }).catch(() => []),
    // THE BYE STRIP (CFP only): the stored seeds + the real results, so it reads before Rd 1 exists.
    sport === 'cfb' ? readBracketModel(g.season ?? seasonNowFor(sport, now), { tz: g.tz ?? undefined }).catch((e) => { console.error('[run five] bracket', e?.message); return null; }) : null,
  ]);
  // THE ROUND CHIP IN VIEW: ?round= (one of the four) else the round in play, else the first. The chips link to it.
  const askedRound = runSport(sport).rounds.includes(String(q.round)) ? String(q.round) : null;
  const selectedRound = askedRound ?? contest?.meta?.round ?? bracket?.model?.rounds.find((r) => r.state === 'on')?.key ?? runSport(sport).rounds[0];
  const stripText = bracket?.model ? roundStripText(bracket.model, selectedRound) : null;
  const byeStrip = stripText ? { text: stripText.text, href: `${sc.base}/bracket?round=${selectedRound}${leagueId != null ? `&league=${leagueId}` : ''}` } : null;
  const roundNav = bracket?.model ? {
    selected: selectedRound,
    hrefFor: (r) => `${sc.base}?round=${r}${leagueId != null ? `&league=${leagueId}` : ''}`,
  } : null;
  const leagues = jf.leagues;
  const spec = runSport(sport);
  const slots = fiveSlots(view);
  const roundLabel = view?.contest ? roundTitle(view.contest, sport) : null;
  const canEnter = g.access.enter && view?.phase === 'open';
  // Each board with the reader's rank on it: the Board page's own standings (lib/run/boardRanks.js).
  const boards = await runBoardOptions(g.uid, leagues, { sport, base: sc.base, season: g.season ?? seasonNowFor(sport, now), preview: g.preview, previewSet: previewSetOf(g.contest), now });
  // JUST JOINED (join-roundtrip): /j/ lands here with ?joined=<id>. Named only when
  // it is one of the reader's own leagues on this board - never from the id alone.
  // With no round yet the card has no button: the header says when it opens, the strip has the dates.
  const joined = joinedLeague(q.joined, leagues);
  // THE HUB: join-first on, signed in or not, and in no contest this round - nothing to show a six for yet.
  const hub = jf.on && contest && jf.pick == null;
  const crews = hub ? [] : await crewAsk(g.uid, contest, sport, jf).catch((e) => { console.error('[run five] crew ask', e?.message); return []; });
  const current = leagueId != null ? `league-${leagueId}` : 'sportsvyn';
  const contestProps = jf.on && !hub ? { leagueId, joinFirst: true } : null;
  const bar = jf.on && !hub && jf.entered.length ? (
    <>
      <RunContestBar base={sc.base} contestId={contest.id} entered={jf.entered} current={current} inSportsvyn={jf.sv} canEdit={canEnter}
        leagues={jf.list} />
      {leagueId != null ? <RunLinkSwitch contestId={contest.id} leagueId={leagueId} linked={jf.linked === true} inSportsvyn={jf.sv} canEdit={canEnter} /> : null}
      {crews.length ? <RunCrewAsk contestId={contest.id} crews={crews} askKey={`run-crew-ask-${sport}-${contest.season_year}`} /> : null}
    </>
  ) : null;

  return (
    <div className="cfp" data-mode={g.access.mode} data-sport={sport}>
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <CfpHead tab="five" title="Your six" preview={g.preview} practice={g.practice} sport={sport}
          sub={view ? `${roundLabel ?? 'This round'} · ${spec.slots.map((s) => spec.slotLabel[s]).join(', ')}` : sc.opens} />
        <GotLeagueCodeGate userId={g.uid} />
        {joined && !jf.on && (
          <section className="cf-card" data-joined-league={joined.id} style={{ padding: '14px', margin: '0 0 14px' }}>
            <p className="cf-note" style={{ margin: '0 0 6px' }}><b>You&rsquo;re in {joined.name}.</b></p>
            <div className="cf-sec" style={{ margin: '0 0 4px' }}><h2>{sc.eyebrow}</h2></div>
            <p className="cf-note" style={{ margin: '0 0 12px' }}>Pick {spec.slots.length} players each round. Your six counts on the {joined.name} board.</p>
            {canEnter
              ? <Link className="cf-btn wide" href={`${sc.base}/pick`} data-set-six>Set your six</Link>
              : view ? <p className="cf-note" style={{ margin: 0 }}>This round is locked - your next six opens with the next round.</p> : null}
          </section>
        )}
        {hub ? (
          <RunHub base={sc.base} contestId={contest.id} canEdit={g.access.enter && view?.phase === 'open'} signedIn={g.uid != null} signinHref={g.signinHref}
            leagues={jf.list} />
        ) : view ? (
          <>
            <CfpFive contestId={view.contest.id} roundLabel={roundLabel} slots={slots} strip={strip} base={sc.base}
              burned={burned.map((b) => ({ ...b, short: cfpShort(b.round, sport) }))} boards={boards} sport={sport}
              canEnter={canEnter} signedIn={g.uid != null} signinHref={g.signinHref}
              phase={view.phase} total={view.total} preview={g.preview} practice={g.practice} contest={contestProps}
              roundNav={roundNav} byeStrip={byeStrip} submit={view.submit ?? null}>{bar}</CfpFive>
            {leagueId != null ? <p className="rj-foot" data-one-six="1">{ONE_SIX_LINE}</p> : null}
          </>
        ) : (
          <CfpFive strip={strip} slots={slots} boards={boards} canEnter={false} base={sc.base} sport={sport} roundNav={roundNav} byeStrip={byeStrip}
            signedIn={g.uid != null} signinHref={g.signinHref} />
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
