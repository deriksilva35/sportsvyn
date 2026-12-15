'use client';

/**
 * GlobalHeader - the one header, on every route.
 *
 * The site ran two. The paper header (HOME / FOOTBALL / SOCCER / MARKET, with a
 * hamburger drawer and real session state) served the homepage, the articles,
 * the soccer surfaces and /market. The ink gridiron header (TODAY / SCORES /
 * NFL / CFB / SOCCER) served /scores, /nfl, /cfb and the game page. A reader
 * moving from the Daily Card to a box score watched the chrome change shape,
 * and the two navs did not agree about where anything was.
 *
 * This is the gridiron header's look with the paper header's brain.
 *
 * WHAT THE MERGE FIXED, each of which was live:
 *   - TODAY pointed at /nfl from all three gridiron call sites, so on /cfb the
 *     "today" link took you to the other league. It now points at /, the Daily
 *     Card, which is what today means.
 *   - The wordmark landed in three different places depending on the route
 *     (/scores by default, /nfl or /cfb where a caller overrode it). It now
 *     always goes to /.
 *   - The MEMBER chip was hardcoded markup. It rendered for signed-out
 *     visitors on every gridiron page - a badge that was simply false. Member
 *     state is now resolved server-side from the entitlement the rest of the
 *     app gates on, and a non-member sees SIGN IN.
 *   - The gridiron header had no mobile treatment at all, only horizontal
 *     scroll. The drawer comes with the merge.
 *
 * SECTION-LOCAL SUB-NAVS ARE UNTOUCHED. A league's Today / Scores & Schedule /
 * Rankings / Fantasy strip is a different layer answering a different question,
 * and unifying it would flatten the site's only sense of place.
 */

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { signOutTarget } from '@/lib/shell/signOutTarget';
import { logOutPurchases } from '@/lib/shell/purchaseBridge';
import { navFor, accountMenu, signinHrefFor, HEADER_CTA, MOCK_DRAFT } from '@/lib/nav';
import Link from 'next/link';
import Wordmark from '@/components/gridiron/Wordmark';
import NavDropdown from '@/components/NavDropdown';
import { isPlayHeaderPath } from '@/lib/shell/playHeader';
import { TAGLINE_CAPS } from '@/lib/brand/tagline';

import './site-chrome.css';
import '@/components/gridiron/gridiron.css';
import './playHeaderWeb.css';

function shortLabel(email) {
  if (!email || typeof email !== 'string') return '';
  const at = email.indexOf('@');
  return at > 0 ? email.slice(0, at) : email;
}

export default function GlobalHeader({
  activeNav = null, arcadeNav = null, session = null, shell = false, isMember = false, arcade = false,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();
  const isAuthed = !!session?.user;
  const label = isAuthed ? shortLabel(session.user.email) : '';
  // THE ARCADE NAV (tue-3, lib/nav.js ARCADE_NAV): `arcade` is decided on the
  // server (arcadeOn) and handed in - this is a client component and cannot read
  // the flag itself.
  const { items: NAV, active } = navFor(arcade, activeNav, arcadeNav);
  const signinHref = signinHrefFor(pathname);
  // THE PLAY LOBBY ON A PHONE (mon-16, Derik): below the nav's collapse the
  // bar draws the centred lockup, as the app does (components/shell/AppHeader);
  // above it the full nav bar is unchanged. / counts when it renders the lobby,
  // which on the web is the arcade theme (app/page.js arcadeFor(false)).
  const play = isPlayHeaderPath(pathname, { lobbyAtRoot: arcade });

  // SIGN OUT ALSO LOGS OUT OF REVENUECAT. The sim's SignOutButton has always
  // done this; the header did not, so signing out from the chrome left the
  // SDK holding the previous user's appUserID in the webview. The next person
  // to sign in on the same device would transact under it until a fresh
  // configure() ran - and because the store transfers a non-consumable to
  // whoever last claimed it, that is exactly how a Pass lands on the wrong
  // account. Best-effort and never allowed to block the sign-out itself.
  async function handleSignOut() {
    try { await logOutPurchases(); } catch { /* never block sign-out */ }
    signOut({ redirectTo: signOutTarget(shell) });
  }

  const accountItems = accountMenu({ shell }).map((it) => (it.action === 'signout'
    ? { label: it.label, onClick: handleSignOut }
    : { label: it.label, href: it.href }));

  // THE APP HEADER MOVED TO THE ROOT LAYOUT. It used to render here, which
  // meant it only appeared on pages importing GlobalHeaderServer - and every
  // /sim page renders its own header instead, so the container showed two
  // different wordmarks depending on which tab you were on. One header
  // decision now lives in components/shell/AppHeader, mounted beside the tab
  // bar; this component's only job in the container is to get out of the way.
  if (shell) return null;

  return (
    <>
      <header className={play ? 'gi-head gh gh--play-web' : 'gi-head gh'}>
        {/* LEFT, ON THE CONTENT EDGE, 1.4x (sun-14): the padding and the size
            are site-chrome.css's (header.gh, .gh .wordmark). */}
        <Wordmark href="/" tight />
        {play && <span className="gh-play-tag">{TAGLINE_CAPS}</span>}

        <nav className="gi-head-nav gh-nav" aria-label="Primary">
          {NAV.map((n) => (
            <Link key={n.key} href={n.href} className={active === n.key ? 'active' : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="gi-head-right gh-right">
          {/* MY SPORTSVYN LEFT THE HEADER. The Today/My Sportsvyn switcher at
              the top of both surfaces is the way between them now, and a
              second, quieter link to the same dashboard is exactly the kind of
              duplicate route the switcher exists to remove. The locked mock's
              nav shows it gone; this is that. */}
          {/* MOCK DRAFT IS A DOOR, NOT THE FUNNEL (sun-16 D). It was the volt
              CTA; the games are the product now, so the button is PLAY and the
              mock draft keeps a quiet link here (signed out, above the
              collapse), an entry in the account menu (signed in) and a line in
              the drawer (below the collapse). It is the mock draft's only door
              in the chrome - the footer lost it in R5. Signed in, the bar
              carries the account label, whose width is the reader's own email:
              with the link too, the nav clipped 18px at 1141, so there it moves
              into the menu. */}
          {!isAuthed && <Link href={MOCK_DRAFT.href} className="gh-mock">{MOCK_DRAFT.label}</Link>}
          {/* The funnel. It is the one thing on this bar a first-time visitor
              can act on, so it keeps the volt and it keeps its place in both
              auth states. */}
          <Link href={HEADER_CTA.href} className="gh-cta">{HEADER_CTA.label}</Link>
          {isAuthed
            ? (
              <span className="gh-account">
                {isMember ? <span className="gi-member">MEMBER</span> : null}
                <NavDropdown label={label} items={accountItems} align="right" />
              </span>
            )
            : <Link href={signinHref} className="gh-signin">SIGN IN</Link>}
        </div>

        <button
          type="button"
          className="gh-burger"
          aria-label={drawerOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((v) => !v)}
        >
          <span /><span /><span />
        </button>
      </header>

      {drawerOpen && (
        <nav className="gh-drawer" aria-label="Menu">
          {/* PLAY is the volt button below; the list does not say it twice (15 Dec). */}
          {NAV.filter((n) => n.href !== HEADER_CTA.href).map((n) => (
            <Link key={n.key} href={n.href} className={active === n.key ? 'active' : undefined}>
              {n.label}
            </Link>
          ))}
          <Link href={MOCK_DRAFT.href} className="gh-drawer-mock">{MOCK_DRAFT.label}</Link>
          {/* Gone from the drawer too - see the desktop bar above. */}
          <Link href={HEADER_CTA.href} className="gh-cta">{HEADER_CTA.label}</Link>
          {isAuthed ? (
            <>
              <div className="gh-drawer-label">
                {label}{isMember ? <span className="gi-member">MEMBER</span> : null}
              </div>
              {/* The menu's Mock Draft is the wide bar's door; the drawer has its own line above. */}
              {accountItems.filter((it) => it.href !== MOCK_DRAFT.href).map((it) => (it.onClick
                ? <button key={it.label} type="button" className="gh-drawer-sub gh-signout" onClick={it.onClick}>{it.label}</button>
                : <Link key={it.label} href={it.href} className="gh-drawer-sub">{it.label}</Link>))}
            </>
          ) : (
            <Link href={signinHref} className="gh-signin">SIGN IN</Link>
          )}
        </nav>
      )}
    </>
  );
}
