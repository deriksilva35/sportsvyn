// lib/brand/emailPalette.js - the colours a plain HTML email must write inline.
// Mail clients ignore CSS variables, so an email cannot read the token layer; its colours live
// here (lib/brand/ is outside the hex ratchet, app/tokens.test.mjs) rather than in the email module.
// Light paper, because an invite is FORWARDED into other people's inboxes.

export const EMAIL_PALETTE = Object.freeze({
  paper: '#FFFFFF',
  page: '#F3F3F8',
  ink: '#1A1650',
  muted: '#4A4870',
  line: '#E4E3EE',
  volt: '#D4FF00',
});
