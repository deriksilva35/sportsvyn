// app/bracket/cfp/gate.js - the read every /bracket/cfp page opens with: who is reading and may
// they see it. FAIL CLOSED: with BRACKET_CFP off a reader who is not the admin gets the 404 - the
// same answer a route that does not exist gives (the Run's gate, app/run/cfp/gate.js).

import { notFound } from 'next/navigation';
import { auth } from '@/auth';
import { bracketAccess } from '@/lib/bracketGame/flag';
import { resolveShellMode } from '@/lib/shell/shell';
import { shellSigninHref } from '@/lib/shell/signinHref';
import { readViewerTz } from '@/lib/gridiron/serverTz';

export async function bracketGate(path = '/bracket/cfp') {
  const session = await auth();
  const uid = session?.user?.id ?? null;
  const access = bracketAccess({ env: process.env, userId: uid });
  if (!access.view) notFound();
  const shell = await resolveShellMode().catch((e) => { console.error('[bracket] shell', e?.message); return null; });
  const tz = await readViewerTz().catch((e) => { console.error('[bracket] tz', e?.message); return null; });
  return {
    access,
    uid: uid == null ? null : Number(uid),
    tz,
    // BRACKET_CFP off and the admin reading: the REAL contest, open to nobody else yet - not a preview.
    adminOnly: access.mode === 'admin',
    signinHref: shellSigninHref(path, shell?.isShell ?? false),
  };
}
