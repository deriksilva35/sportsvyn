// lib/leagues/shareInvite.js - the invite link and the share tap, client-safe.
// Moved out of components/leagues/InviteSheet.js (which re-exports both) so a
// surface that only SHARES an invite - The Run's league sheet - does not pull in
// the owner's reset action.

import { sendShare } from '@/lib/shell/bridge';

const SITE = 'https://sportsvyn.com';
export const inviteUrl = (key) => `${SITE}/j/${key}`;

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Native bridge -> Web Share -> clipboard. Returns 'shared' | 'copied' | null. */
export async function shareInvite({ url, title }) {
  if (sendShare({ url, title })) return 'shared';
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try { await navigator.share({ url, title, text: title }); return 'shared'; } catch (e) {
      if (e?.name === 'AbortError') return null;
    }
  }
  return (await copyText(url)) ? 'copied' : null;
}
