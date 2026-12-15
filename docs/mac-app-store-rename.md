# For the Mac session: rename the App Store listing Draftvyn -> Sportsvyn (filed 15 Dec 2026)

Ask (Derik, 15 Dec): in the NEXT app version, the App Store listing is named **Sportsvyn**, not Draftvyn.

Why now: the web's new "Get the app" bar (phone-width Safari/Chrome, never in the app) says
"Sportsvyn is better in the app" and opens the listing at
https://apps.apple.com/us/app/draftvyn/id6792846231 - which still says Draftvyn.

What changes (App Store Connect, with the next version):
- App Information -> Name: `Sportsvyn` (subtitle as Derik wants it).
- The listing's screenshots/description if they say Draftvyn.
- The home-screen name (`CFBundleDisplayName`) in the native repo, if it is still Draftvyn.

What does NOT change, and must not:
- The bundle id `com.sportsvyn.draftvyn` and app id `6792846231` - the web's universal links
  (lib/aasa.js) and the shell's UA token (`SportsvynApp/1`) depend on them.
- The URL: Apple keeps `id6792846231`; the `/draftvyn/` slug in it is cosmetic and still resolves.
  Once renamed, the Vercel env APP_STORE_URL can be updated to the new slug (no code change).

Web follow-ups once the rename is live (this repo):
- components/appstore/appBannerCopy.js (the older inline banner) still says "Draftvyn".
- lib/email/morningSend.js APP_STORE_FALLBACK uses the /draftvyn/ slug.
