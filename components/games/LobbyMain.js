// components/games/LobbyMain.js - the lobby's <main>, one render for its two doors
// (tue-3): /games and / under the arcade theme. PRESENTATIONAL ON PURPOSE: each
// page keeps its own header, its own shell sign-in guard with its OWN
// destination, and its own lobby read, in its own source - the invariants
// lib/shell/signedOut.test.mjs holds every guarded tab to. Only the drawing is
// shared, so the two doors cannot drift apart.
import LobbyV3 from '@/components/games/LobbyV3';
import { shellSigninHref } from '@/lib/shell/signinHref';
import TzCookie from '@/components/gridiron/TzCookie';
import LobbyHealth from '@/components/games/LobbyHealth';

// `top`: optional server-rendered node first inside <main> (Play's invite cards; the home door passes none).
export default function LobbyMain({ v, chip, userId = null, isShell = false, top = null, strip = null }) {
  return (
    <main className="lob lv" data-surface="ink">
      {/* sv_tz, so the Play lobby's next server paint is already in the
          reader's zone (its times and its header's zone label agree). */}
      <TzCookie />
      {top}
      {/* THE COIN STRIP (coins-2 B4): /games passes it with COINS=on; / never does. */}
      {strip}
      {v
        ? (
          <>
          {/* The health marker is read server-side here; stripped from v so it never rides the client payload. */}
          <LobbyHealth health={v.health} signedIn={userId != null} />
          <LobbyV3
            v={(({ health: _health, ...rest }) => rest)(v)}
            chip={chip}
            signedIn={userId != null}
            signinHref={(dest) => shellSigninHref(dest, isShell)}
            userId={userId == null ? null : Number(userId)}
          />
          </>
        )
        : (
          <section className="mod" data-sv-lobby-error="">
            <p className="muted">The lobby is having a moment. Try again shortly.</p>
          </section>
        )}
    </main>
  );
}
