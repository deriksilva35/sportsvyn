/**
 * GET /j/<key>/join - THE AUTO-JOIN (15 Dec, Derik): the reader chose JOIN before signing in, so after any sign-in
 * door (Apple, the emailed code, a new account through the age screen, the app) the join happens here with no second
 * tap, and they land on the game's join step with "You're in <league> ✓" (?in=<leagueId>).
 *
 * THE GUARD: it joins ONLY when this browser's first-party sv_invite_join cookie names THIS key (lib/leagues/pendingInvite.js
 * autoJoinFor) - set ONLY by our own "Sign in to join" (/j/<key>/go), never by viewing a page. A /j/<key>/join link on
 * its own, with no cookie, joins nobody: it goes back to the page with the button. The join itself is the same
 * joinByInvite the button calls (age gate, capacity, removals, late joins), and the cookie is spent either way.
 */
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { parseInviteKey, invitePath } from '@/lib/leagues/code';
import { PENDING_INVITE_COOKIE, JOIN_INTENT_COOKIE, autoJoinFor } from '@/lib/leagues/pendingInvite';
import { joinByInvite } from '@/lib/leagues/invite';
import { ageGateRefusal } from '@/lib/auth/ageGateDb';
import { withJoinedFlag } from '@/lib/leagues/joinedBanner';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const { code } = await params;
  const key = parseInviteKey(code);
  const secure = new URL(request.url).protocol === 'https:';
  const go = (p, { spend = false } = {}) => {
    const res = NextResponse.redirect(new URL(p, request.url), 303);
    res.headers.set('Cache-Control', 'private, no-store');
    if (spend) for (const n of [PENDING_INVITE_COOKIE, JOIN_INTENT_COOKIE]) res.cookies.set(n, '', { path: '/', maxAge: 0, sameSite: 'lax', secure });
    return res;
  };
  if (!key) return go('/leagues');
  const here = invitePath(key.value);
  const session = await auth().catch((e) => { console.error('[invite-join] auth', e?.message); return null; });
  const uid = session?.user?.id == null ? null : Number(session.user.id);
  if (uid == null) return go(here);
  if (!autoJoinFor(request.cookies.get(JOIN_INTENT_COOKIE)?.value, key.value)) return go(here);
  const ageRefused = await ageGateRefusal(uid).catch((e) => { console.error('[invite-join] age gate', e?.message); return { ok: false }; });
  if (ageRefused) return go(here, { spend: true });
  const r = await joinByInvite(uid, key.value).catch((e) => {
    console.error('[invite-join] join failed', { uid, message: e?.message });
    return { ok: false };
  });
  // A refusal (full, removed, closed) is spent too: /j/<key> says which, from the league as it is now.
  if (!r?.ok) return go(here, { spend: true });
  console.log('[invite-join] joined', { uid, leagueId: r.leagueId, already: !!r.already });
  return go(withJoinedFlag(r.landHref ?? `/leagues/${r.leagueId}`, r.leagueId), { spend: true });
}
