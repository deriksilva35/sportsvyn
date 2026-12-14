'use client';

// components/leagues/InviteRemember.js - /j/<key>'s memory (lib/leagues/pendingInvite.js).
// Signed out: remember the key for a day so any sign-up comes back here.
// Signed in: forget it - the reader is on the page with the button.

import { useEffect } from 'react';
import { pendingInviteCookie, clearPendingInviteCookie } from '@/lib/leagues/pendingInvite';

export default function InviteRemember({ inviteKey, signedIn }) {
  useEffect(() => {
    try {
      const c = signedIn
        ? clearPendingInviteCookie()
        : pendingInviteCookie(inviteKey, { secure: window.location.protocol === 'https:' });
      if (c) document.cookie = c;
    } catch (e) {
      // A blocked cookie just means no rescue; the button still works.
      console.warn('[invite-remember] cookie not set', e?.message);
    }
  }, [inviteKey, signedIn]);
  return null;
}
