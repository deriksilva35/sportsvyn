/**
 * /admin/player-status - set a player's availability for The Run (CFP: college,
 * ?sport=cfb, the default; NFL playoffs: ?sport=nfl).
 * Gated by proxy.js Basic Auth on /admin/*, and the action calls requireAdmin()
 * first as well (an action can be POSTed to a non-admin path).
 * Statuses: active / Q / OUT / OPTED OUT. OUT and OPTED OUT cannot be added to a
 * five and push owners who already hold him (lib/run/statusAlerts.js).
 */
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { STATUSES, STATUS_LABEL, clearAdminStatus } from '@/lib/run/status';
import { applyPlayerStatus, STATUS_SPORTS } from '@/lib/run/statusApply';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Player status - admin', robots: { index: false, follow: false } };

const sportOf = (v) => (STATUS_SPORTS.includes(String(v)) ? String(v) : 'cfb');

async function setStatusAction(formData) {
  'use server';
  await requireAdmin();
  const sport = sportOf(formData.get('sport'));
  await applyPlayerStatus({
    sport,
    playerId: formData.get('player_id'),
    status: String(formData.get('status') ?? ''),
    note: formData.get('note'),
    by: 'admin',
  });
  revalidatePath('/admin/player-status');
}

// "Back to feed": the NFL has an injury feed (lib/run/nflInjuries.js), and an admin row wins over it
// until it is cleared here. The next sync run decides the player's status again.
async function clearStatusAction(formData) {
  'use server';
  await requireAdmin();
  await clearAdminStatus({ sport: sportOf(formData.get('sport')), playerId: formData.get('player_id') });
  revalidatePath('/admin/player-status');
}

export default async function PlayerStatusPage({ searchParams }) {
  const sp = (await searchParams) ?? {};
  const q = String(sp.q ?? '').trim().slice(0, 80);
  const SPORT = sportOf(sp.sport);
  const like = `%${q}%`;
  const rows = q.length >= 2 ? await sql`
    SELECT p.id, p.full_name, p."position", t.name AS team, ps.status, ps.note, ps.source
      FROM players p
      JOIN teams t ON t.id = p.current_team_id
      JOIN leagues l ON l.id = t.league_id AND l.slug = ${SPORT}
      LEFT JOIN player_status ps ON ps.player_id = p.id AND ps.sport = ${SPORT}
     WHERE p.full_name ILIKE ${like} OR t.name ILIKE ${like}
     ORDER BY p.full_name LIMIT 25` : [];
  const flagged = await sql`
    SELECT p.id, p.full_name, t.name AS team, ps.status, ps.note, ps.source, ps.updated_at
      FROM player_status ps JOIN players p ON p.id = ps.player_id LEFT JOIN teams t ON t.id = p.current_team_id
     WHERE ps.sport = ${SPORT} AND (ps.status <> 'active' OR ps.note IS NOT NULL) ORDER BY ps.updated_at DESC LIMIT 100`;
  return (
    <main style={{ padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 20 }}>Player status - {SPORT.toUpperCase()}</h1>
      <p data-sports>
        {STATUS_SPORTS.map((s) => (
          <a key={s} href={`?sport=${s}`} style={{ marginRight: 12, fontWeight: s === SPORT ? 700 : 400 }}>{s.toUpperCase()}</a>
        ))}
      </p>
      <form method="get">
        <input type="hidden" name="sport" value={SPORT} />
        <input name="q" defaultValue={q} placeholder="player or team" /> <button type="submit">Search</button>
      </form>
      {rows.map((r) => (
        <form key={r.id} action={setStatusAction} data-player={r.id} style={{ margin: '6px 0' }}>
          <input type="hidden" name="player_id" value={r.id} />
          <input type="hidden" name="sport" value={SPORT} />
          <b>{r.full_name}</b> {r.position} - {r.team}{' '}
          <select name="status" defaultValue={r.status ?? 'active'}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>{' '}
          <input name="note" defaultValue={r.note ?? ''} placeholder="note" maxLength={200} />{' '}
          <button type="submit">Save</button>
          {r.source === 'admin' && SPORT === 'nfl' ? (
            <>{' '}<button type="submit" formAction={clearStatusAction} data-clear={r.id}>Back to feed</button></>
          ) : r.source === 'provider' ? <small> (feed)</small> : null}
        </form>
      ))}
      <h2 style={{ fontSize: 16 }}>Flagged now ({flagged.length})</h2>
      <ul data-flagged>
        {flagged.map((f) => <li key={f.id}>{f.full_name} ({f.team}) - {STATUS_LABEL[f.status]}{f.note ? ` - ${f.note}` : ''}{f.source === 'provider' ? ' (feed)' : ''}</li>)}
      </ul>
    </main>
  );
}
