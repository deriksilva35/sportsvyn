# Universal links in the app: the native half (for the Mac session, 15 Dec 2026)

Bug: Derik tapped his own invite link (`https://sportsvyn.com/j/64EFDVG2J9FZ`, league 21) and the app
showed Games. The web half is fixed and live (#200). Whether the app also needs a new build depends on
one thing this repo cannot see: **does the shipping binary carry `@capacitor/app`, and does its
AppDelegate hand universal links to Capacitor?** The native project lives in ~/sportsvyn-mock-app on
the Mac (the droplet's ios/ copy is dead).

## What the web code already does (live, no build needed)

- `/j/<key>` for a member or the owner redirects to the league (its Run board, else the league home).
- The resume rule (lib/shell/resumeRule.js) never sends `/j/*`, `/cfb/game/*`, `/nfl/game/*` to Games,
  and keeps a cold start that came through a redirect where it landed.
- components/shell/ResumeManager.js listens for `App.appUrlOpen` and reads `App.getLaunchUrl()` once per
  webview session, then routes to the link's path. It feature-detects `window.Capacitor.Plugins.App`:
  **without the plugin this part does nothing.**

These cover a binary that LOADS the tapped URL into the webview. Capacitor's iOS default does not: it
fires `appUrlOpen` and leaves the webview where it was. Then only the listener can move it.

## Test first (Derik, after #200 is live)

1. App killed. Tap the invite link in Messages. Expected: his league's Run board.
2. App open in the background on another page. Tap the link again. Same.
3. Add `?debug=resume` to any app URL to see the resume rule's last decision on screen.

If both land on the league, nothing to build. If either shows Games (or stays where it was), do the steps below.

## Mac steps, if the test fails

1. Is the plugin there? In ~/sportsvyn-mock-app: `npx cap ls` (or check package.json) for `@capacitor/app`.
   If missing (Cap 7 pinned, do not take a v8):
   ```
   npm install @capacitor/app@^7
   npx cap sync ios
   ```
2. AppDelegate.swift must forward universal links (the Capacitor template does; check it was not removed):
   ```swift
   func application(_ application: UIApplication, continue userActivity: NSUserActivity,
                    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
     return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
   }
   ```
3. Associated Domains: `applinks:sportsvyn.com` stays as is (lib/aasa.js claims /j/*, /cfb/game/*, /nfl/game/*,
   /games*, /daily*, /sim*; auth paths excluded).
4. Build, install on device, rerun the three tests above.
