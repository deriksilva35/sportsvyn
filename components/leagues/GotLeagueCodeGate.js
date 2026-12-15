// components/leagues/GotLeagueCodeGate.js - SERVER: "Got a league code?" only for a signed-in reader in no leagues.
import { sql } from '@/lib/db';
import { showsGotCode } from '@/lib/leagues/joinedBanner';
import GotLeagueCode from './GotLeagueCode';

export default async function GotLeagueCodeGate({ userId }) {
  if (userId == null) return null;
  const [r] = await sql`SELECT count(*)::int AS n FROM league_members WHERE user_id = ${Number(userId)}`.catch((e) => {
    console.error('[got-code] count', e?.message);
    return [{ n: 1 }];
  });
  return showsGotCode(userId, r?.n) ? <GotLeagueCode /> : null;
}
