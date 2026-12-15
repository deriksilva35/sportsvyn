/**
 * /j/<key> - THE LEAGUE INVITE LINK (Leagues V1, fri-1). <key> is the link
 * token the share sheet hands out (twelve characters) or the six-character
 * code; lib/leagues/code.js parseInviteKey() tells them apart. The Apple
 * app-site-association claims /j/* (lib/aasa.js), so in Messages this opens the
 * app straight onto this page.
 *
 * NO WRITE ON RENDER. This page is a preview - the league's name, its games,
 * how it is scored, how full it is and who runs it - and the JOIN is a tap
 * (components/leagues/InviteJoin.js, a server action). A full league, a league
 * that started with late joins off, and a reset link each render their
 * sentence and no button.
 *
 * SIGNED OUT: in the app, the sign-in law sends the reader to sign-in and back
 * here (requireSignInInShell). On the web the preview renders with SIGN IN TO
 * JOIN, whose round trip lands back on this exact URL - so a link unfurled by a
 * group chat (the OG card, P4) has a page to read rather than a redirect.
 */

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { JOIN_INTENT_COOKIE, autoJoinFor, autoJoinPath, signInToJoinPath } from '@/lib/leagues/pendingInvite';
import { auth } from '@/auth';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { resolveShellMode, simViewport } from '@/lib/shell/shell';
import { requireSignInInShell } from '@/lib/shell/signedOut';
import { invitePreview } from '@/lib/leagues/invite';
import { REFUSALS, invitePath, parseInviteKey } from '@/lib/leagues/code';
import { inviteLine, rulesLine, joinWindowLine, inviteChips } from '@/lib/leagues/describe';
import { memberLandHref } from '@/lib/leagues/invite';
import InviteJoin from '@/components/leagues/InviteJoin';
import InviteRemember from '@/components/leagues/InviteRemember';
import '../../leagues/leaguesV1.css';

export const dynamic = 'force-dynamic';

export async function generateViewport() {
  return simViewport(await resolveShellMode());
}

export async function generateMetadata({ params }) {
  const { code } = await params;
  const p = await invitePreview(code).catch(() => null);
  const lg = p?.league;
  return {
    title: lg ? `Join ${lg.name} - Sportsvyn` : 'League invite - Sportsvyn',
    description: lg ? inviteLine(lg) : 'Play the games with your people. Free, always.',
    robots: { index: false, follow: false },
    // The invite card (./opengraph-image.js) needs an absolute URL in the
    // unfurl; app/layout.js sets no metadataBase, so this route does.
    metadataBase: new URL('https://sportsvyn.com'),
    openGraph: { title: lg ? `Join ${lg.name}` : 'League invite', description: lg ? inviteLine(lg) : undefined, siteName: 'Sportsvyn' },
  };
}

export default async function InvitePage({ params }) {
  const { code } = await params;
  const key = parseInviteKey(code);
  const dest = invitePath(key?.value ?? code);
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const isShell = await resolveShellMode();
  // THE APP, SIGNED OUT: through /go, so the choice to join is remembered across the sign-in (15 Dec).
  if (isShell && userId == null && key) redirect(signInToJoinPath(key.value));
  requireSignInInShell({ isShell, userId, dest });

  const uid = userId == null ? null : Number(userId);
  const p = await invitePreview(code, uid).catch(() => ({ ok: false, reason: 'failed', league: null, already: false }));
  const lg = p.league;
  // ALREADY IN (a member, or the owner opening his own link): straight to the league - its Run board when it plays
  // The Run, else the league home. Never a preview with a button, never Games (15 Dec).
  if (lg && p.already) redirect(memberLandHref(lg));
  // THE READER ALREADY CHOSE JOIN (15 Dec): back from sign-in with this invite remembered - join now, no second tap.
  if (lg && uid != null && !p.reason && autoJoinFor((await cookies()).get(JOIN_INTENT_COOKIE)?.value, key?.value)) redirect(autoJoinPath(key.value));
  const windowLine = lg && !p.reason && !p.already ? joinWindowLine(lg) : null;

  return (
    <>
      <GlobalHeaderServer activeNav="leagues" />
      <main className="lv" data-surface="ink">
        {!lg ? (
          <section className="lv-hero" data-invite-state="dead">
            <p className="lv-hero-eb">League invite</p>
            <p className="lv-refusal">{REFUSALS[p.reason] ?? REFUSALS.failed}.</p>
            <Link className="lv-btn lv-btn--block" href="/leagues">Go to your leagues</Link>
          </section>
        ) : (
          <section className="lv-hero" data-invite-state={p.reason ?? 'open'}>
            <p className="lv-hero-eb">You&rsquo;re invited{lg.owner_handle ? ` by @${lg.owner_handle}` : ''}</p>
            <h1 className="lv-hero-name">{lg.name}</h1>
            <div className="lv-chips">
              {inviteChips(lg).map((c) => <span className="lv-chip" key={c}>{c}</span>)}
            </div>
            {/* NAME THE GAME, LOUDLY (join-roundtrip): a Run league says which game and how
                many to pick, before anything else asks for a tap (lib/leagues/gameHeadline.js). */}
            {lg.headline && (
              <div className="lv-invited" data-invite-game={lg.headline.sport}>
                <p className="lv-title">{lg.headline.title}</p>
                <p className="lv-invited-name">{lg.headline.line}</p>
              </div>
            )}
            <p className="lv-hero-line">{rulesLine(lg)}</p>
            {windowLine && <p className="lv-hero-line">{windowLine}</p>}
            {p.reason ? (
              <p className="lv-refusal" role="status">{REFUSALS[p.reason] ?? REFUSALS.failed}.</p>
            ) : uid == null ? (
              <>
                <p className="lv-hero-line" data-signin-to-join><b>Join {lg.name}:</b> sign in to join</p>
                <a className="lv-btn lv-btn--primary lv-btn--block" href={signInToJoinPath(key.value)} data-signin-join>Sign in to join</a>
              </>
            ) : (
              <InviteJoin inviteKey={key.value} name={lg.name} landHref={lg.landHref ?? null}
                after={lg.headline ? `Then ${lg.headline.cta.toLowerCase()}.` : null} />
            )}
            {/* SIGN-UP FROM HERE COMES BACK HERE. The button's callbackUrl does it on
                the same tab; this remembers the invite for a day in case the reader
                signs in some other way (the header, a new tab). /age/check, which
                every fresh session passes once, sends them back (lib/leagues/pendingInvite.js). */}
            {key && <InviteRemember inviteKey={key.value} signedIn={uid != null} />}
            <p className="lv-note">Free, always. Your picks stay yours; the league just puts your people on one board.</p>
          </section>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
