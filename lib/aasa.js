/**
 * lib/aasa.js — Apple App Site Association (Universal Links) content.
 *
 * Served as application/json (no file extension) at
 * /.well-known/apple-app-site-association by
 * app/.well-known/apple-app-site-association/route.js.
 *
 * INERT until a native build with the associated-domains entitlement for this
 * appID claims the domain. Serving this file has zero effect on current web
 * users or the build in review — nothing intercepts these paths until an
 * installed app declares `applinks:sportsvyn.com` and matches this appID.
 *
 * appID = <TeamID>.<BundleID> = 87BX25MUHY.com.sportsvyn.draftvyn
 * AUTH IS NEVER A UNIVERSAL LINK (Derik, 3 Dec). The callback used to be claimed "so a signed
 * installed app can catch the OAuth return" - but the app never leaves its webview to sign in
 * (Sign in with Apple runs inside it: capacitor.config allowNavigation appleid.apple.com, and Apple's
 * form_post returns in-domain), and there is no Google provider. What the claim DID do: on an Apple
 * Silicon Mac (which runs the iOS app) and on an iPhone with the app installed, Safari's own Sign in
 * with Apple was handed to the app at /api/auth/callback/apple. So every auth path is EXCLUDED, first,
 * before any claim: /api/auth/*, /auth/*, /signin*, /signout*.
 *
 * TWO FORMS, one list: `components` (iOS 13+ / macOS, read in order, first match wins - the excludes
 * lead) and `paths` (older iOS, where "NOT <path>" excludes and order also matters). `appIDs` beside
 * the legacy `appID` for the same reason. Apple caches this on its CDN; a change reaches devices in
 * up to 24-48 h (check https://app-site-association.cdn-apple.com/a/v1/sportsvyn.com).
 *
 * CLAIMED: the whole sim surface and the two GAME PAGE routes.
 *
 * THE GAME PAGES ARE HERE BECAUSE OF THE LIVE ACTIVITY (relay 3B item 5). The
 * Activity carries https://sportsvyn.com/<league>/game/<slug> in its static
 * attributes, and tapping the card or the island opens that URL - which lands
 * in Safari, not the app, unless the domain association claims the path. The
 * same claim is what makes a game link shared in Messages open the app.
 *
 * BOTH LEAGUES, not just NFL: app/cfb/game/[slug] is a real route and a CFB
 * link is exactly as shareable as an NFL one.
 *
 * /games* (thu-21): the app's home is Games, so a shared games link opens the
 * app there. /sim* stays for older links.
 *
 * /j/* IS THE LEAGUE INVITE LINK (thu-19, Leagues V1 P1): a /j/<code> shared in
 * Messages opens the app straight onto the join. It ships WITH the /j/ route -
 * claiming a path the site does not serve would open the app on a 404. The
 * bundle id stays draftvyn after the rename, so the appID does not change.
 *
 * /daily* IS THE DAILY'S SHARE LINK (relay mon-12): the share card's text
 * carries sportsvyn.com/daily, so a friend with the app installed opens it
 * there, and without it lands on the web board (app/daily/page.js 308s to
 * /daily/board). One claim covers the short link, today's board and a
 * result's /daily/board/<date>.
 */

export const APP_ID = '87BX25MUHY.com.sportsvyn.draftvyn';

/** Never opened in the app: every auth surface. Order matters - these lead. */
export const AUTH_EXCLUDES = Object.freeze(['/api/auth/*', '/auth/*', '/signin*', '/signout*']);

/** Opened in the app when installed. */
export const CLAIMS = Object.freeze(['/sim*', '/nfl/game/*', '/cfb/game/*', '/j/*', '/games*', '/daily*']);

export const APPLE_APP_SITE_ASSOCIATION = {
  applinks: {
    apps: [],
    details: [
      {
        appID: APP_ID,
        appIDs: [APP_ID],
        components: [
          ...AUTH_EXCLUDES.map((p) => ({ '/': p, exclude: true, comment: 'auth stays in the browser' })),
          ...CLAIMS.map((p) => ({ '/': p })),
        ],
        paths: [...AUTH_EXCLUDES.map((p) => `NOT ${p}`), ...CLAIMS],
      },
    ],
  },
};
