// lib/run/rankText.js - "3rd of 41" / "no entry yet". PURE, client-safe (no db import).

import { ordinal } from '../leagues/standings.js';

export function rankText(standing) {
  return standing ? `${ordinal(standing.rank)} of ${standing.total}` : 'no entry yet';
}
