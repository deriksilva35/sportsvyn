/**
 * /games - the arcade's front door, and the app's Games tab through the shell.
 *
 * ONE SURFACE, TWO DOORS. The homepage is the publication's door and keeps the
 * Daily module and yesterday strip; this is the arcade's. Per app mock v0.2 the
 * same lobby renders as the native Games tab, so it is built once here rather
 * than twice.
 *
 * v3 IS THE WHOLE PAGE NOW (docs/design/mocks/games-v3.html). v2 answered "what
 * is there"; v3 answers "what should I do" - one now card, four game rows, four
 * chips - and there is no toggle between them, because two lobbies is two sets
 * of numbers to keep honest.
 *
 * CHIPS ARE URL PARAMS, NOT AN ISLAND, for the three reasons v2's panes were:
 * no hydration flash, a shareable link to any chip, and each chip's payload
 * fetched and leak-tested on its own. normalizeChip() maps every v2 ?pane=
 * value onto one of the four, so no bookmark that exists today breaks.
 *
 * THE STANDINGS LAW APPLIES TO EVERY NUMBER HERE. See lib/games/read.js: every
 * figure comes from a revealed day or a settled contest, with the single
 * exception of the viewer's own state in the game they are playing.
 */

import GotLeagueCodeGate from '@/components/leagues/GotLeagueCodeGate';
import { auth } from '@/auth';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { resolveShellMode, simViewport } from '@/lib/shell/shell';
import { lobbyV3 } from '@/lib/games/lobbyV3';
import { pageCatch } from '@/lib/games/lobbySection';
import { readViewerTz } from '@/lib/gridiron/serverTz';
import LobbyMain from '@/components/games/LobbyMain';
import LeagueInviteCards from '@/components/leagues/LeagueInviteCards';
import { invitesFor } from '@/lib/leagues/leagueInvites';
import { normalizeChip } from '@/lib/games/lobby';
import CoinStrip from '@/components/coins/CoinStrip';
import { coinsEnabled, coinsLaunchMode } from '@/lib/coins/mint';
import { drumView } from '@/lib/coins/drum';
import '@/components/coins/coins.css';
import './games.css';
import './lobbyV3.css';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'The Games - Sportsvyn',
  description: 'Game day, every day. One account. One handle. Every board.',
};

export async function generateViewport() {
  return simViewport(await resolveShellMode());
}

export default async function GamesPage({ searchParams }) {
  const sp = (await searchParams) ?? {};
  const chip = normalizeChip(sp.pane);
  const boardKey = sp.b == null ? null : String(sp.b);
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const isShell = await resolveShellMode();
  // PLAY IS WHERE A SIGNED-OUT APP LAUNCH LANDS (Option A, tue-2). The native
  // start URL 307s here (proxy.js step 0b), and this used to bounce a stranger
  // to /signin in the container. Now they land on the lobby, whose Daily card
  // plays signed out (a guest run, claimed at sign-in - lib/daily/guestRuns.js).
  // The other tabs keep their sign-in guard. The redirect lived in THIS web
  // route, not in the iOS shell, so no binary change is involved.
  // THE PLAY LOBBY'S SPORT CHIP (?sport=) and the zone the server knows the
  // reader is in (sv_tz), so its first paint names the same zone as its times.
  const tz = await readViewerTz();
  const v = await lobbyV3(userId, { chip, boardKey, sport: sp.sport, tz, route: '/games' }).catch(pageCatch('lobby-v3', { route: '/games', uid: userId }));
  // THE COIN STRIP (coins-2 B4): flag on, signed in; a failed read hides it, never the lobby.
  const coins = coinsEnabled() && userId != null ? await drumView({ userId }).catch(pageCatch('coin-strip', { route: '/games', uid: userId }, null)) : null;

  // LEAGUE INVITES (league types, part 2): a run-it-back invite or a crew nudge sits at the top of Play until
  // answered or its game locks. In-app only. Before migration 158 this reads nothing and renders nothing.
  const cards = userId == null ? [] : await invitesFor(Number(userId), { tz }).catch(pageCatch('lobby-v3:invitesFor', { route: '/games', uid: userId }, []));

  return (
    <>
      <GlobalHeaderServer activeNav="games" />
      {/* THE LOBBY'S DRAWING IS SHARED with / under the arcade theme (tue-3,
          components/games/LobbyMain); the guard and the read above stay here. */}
      <LobbyMain v={v} chip={chip} userId={userId} isShell={isShell} top={cards.length ? <LeagueInviteCards cards={cards} skin="lg" /> : <GotLeagueCodeGate userId={userId} />} strip={coins ? <CoinStrip view={coins} launch={coinsLaunchMode()} /> : null} />
      <SiteFooter />
    </>
  );
}
