/**
 * /bracket/cfp/<handle> and /bracket/cfp/me - YOUR BRACKET: the tiles and the four-column tree.
 *
 * ANOTHER READER'S BRACKET IS HIDDEN UNTIL THE LOCK. That rule is the engine's (entryView answers
 * { hidden: true } server-side, no picks in the payload); this page only prints "Hidden until the lock".
 * /me is the reader's own and needs a sign-in. Gated like every /bracket/cfp page.
 */

import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import BracketHead from '@/components/bracketGame/BracketHead';
import BracketTree, { BracketHidden } from '@/components/bracketGame/BracketTree';
import { parseEntryId } from '@/lib/bracketGame/hrefs';
import { bracketGate } from '../gate';
import { readContest, isLocked, loadTree } from '../load';
import '../../../run/cfp/cfp.css';
import '../bracket.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Bracket · The Bracket · CFP - Sportsvyn' };

export default async function BracketTreePage({ params, searchParams }) {
  const { handle: raw } = await params;
  const sp = (await searchParams) ?? {};
  // ?b= AND ?league= ARE STRICT: a malformed one, or a bracket the reader may not open (not theirs, not one a league
  // they are in counts), is a 404 - never a quiet fallback to some other bracket.
  const askedB = sp.b !== undefined;
  const wanted = parseEntryId(sp.b);
  const askedLeague = sp.league !== undefined;
  const leagueQ = typeof sp.league === 'string' && /^[1-9]\d{0,9}$/.test(sp.league) ? sp.league : null;
  if ((askedB && wanted == null) || (askedLeague && leagueQ == null)) notFound();
  const handle = decodeURIComponent(String(raw ?? '')).replace(/^@/, '');
  const g = await bracketGate(`/bracket/cfp/${encodeURIComponent(handle)}`);
  const me = handle.toLowerCase() === 'me';
  if (me && g.uid == null) redirect(g.signinHref);
  const now = new Date();
  const contest = await readContest(now);
  if (!contest) notFound();
  const locked = isLocked(contest, now);
  const t = await loadTree(g, contest, handle, now, wanted, leagueQ);
  // /me with no bracket yet: before the lock go and fill one; after it there is nothing to show.
  if (t.kind === 'missing' && (askedB || askedLeague || !me)) notFound();
  if (t.kind === 'missing' && me && !locked) redirect('/bracket/cfp');

  const title = t.kind === 'ok' && t.isYou ? 'YOUR BRACKET' : t.kind === 'missing' ? 'NO BRACKET' : 'BRACKET';
  return (
    <div className="cfp">
      <GlobalHeaderServer activeNav="games" />
      <div className="cf-wrap">
        <BracketHead tab="bracket" title={title} adminOnly={g.adminOnly}
          sub={t.kind === 'ok' ? (t.isYou ? null : `${t.handle}${t.bracketName ? ` · ${t.bracketName}` : ''}${t.house ? ' · house' : ''}`) : null} />
        {t.kind === 'hidden' ? <BracketHidden name={t.handle} /> : null}
        {t.kind === 'missing' ? (
          <p className="cf-note" data-no-bracket="1">You did not fill out a bracket before the lock. <Link href="/bracket/cfp/board">See the board</Link>.</p>
        ) : null}
        {t.kind === 'ok' ? <BracketTree {...t.props} editHref={t.isYou && !locked ? `/bracket/cfp?${t.entryId != null ? `b=${t.entryId}&` : ''}view=picks` : null} /> : null}
      </div>
      <SiteFooter />
    </div>
  );
}
