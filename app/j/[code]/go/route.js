/**
 * GET /j/<key>/go - "SIGN IN TO JOIN" (15 Dec). The reader chose JOIN while signed out: remember that choice in the
 * first-party sv_invite cookie (lib/leagues/pendingInvite.js) and send them to sign in with /j/<key> as the way back.
 * Every sign-in door ends on /j/<key> (the callbackUrl, or /age/check, which every new session passes), and there
 * the cookie turns into the join (/j/<key>/join) - no second tap.
 *
 * Signed in already: straight to /j/<key>. A key that does not parse: /leagues. Writes nothing but the cookie.
 */
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { parseInviteKey, invitePath } from '@/lib/leagues/code';
import { PENDING_INVITE_COOKIE, JOIN_INTENT_COOKIE, PENDING_INVITE_MAX_AGE } from '@/lib/leagues/pendingInvite';
import { shellSigninHref } from '@/lib/shell/signinHref';
import { resolveShellMode } from '@/lib/shell/shell';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const { code } = await params;
  const key = parseInviteKey(code);
  const go = (p) => {
    const res = NextResponse.redirect(new URL(p, request.url), 303);
    res.headers.set('Cache-Control', 'private, no-store');
    return res;
  };
  if (!key) return go('/leagues');
  const back = invitePath(key.value);
  const session = await auth().catch((e) => { console.error('[invite-go] auth', e?.message); return null; });
  const isShell = await resolveShellMode().catch((e) => { console.error('[invite-go] shell', e?.message); return false; });
  const res = go(session?.user?.id != null ? back : shellSigninHref(back, isShell));
  // Both: sv_invite brings any sign-in door back to /j/<key> (/age/check); sv_invite_join says JOIN was pressed.
  const opts = { path: '/', maxAge: PENDING_INVITE_MAX_AGE, sameSite: 'lax', secure: new URL(request.url).protocol === 'https:' };
  res.cookies.set(PENDING_INVITE_COOKIE, key.value, opts);
  res.cookies.set(JOIN_INTENT_COOKIE, key.value, opts);
  return res;
}
