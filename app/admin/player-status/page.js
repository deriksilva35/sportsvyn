/**
 * /admin/player-status - set a college player's availability for The Run (CFP).
 * Gated by proxy.js Basic Auth on /admin/*, and the action calls requireAdmin()
 * first as well (an action can be POSTed to a non-admin path).
 * Statuses: active / Q / OUT / OPTED OUT. OUT and OPTED OUT cannot be added to a
 * five and push owners who already hold him (lib/run/statusAlerts.js).
 */
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { STATUSES, STATUS_LABEL, setStatus, isBlocking } from '@/lib/run/status';
import { sendSwapAlerts } from '@/lib/run/statusAlerts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Player status - admin', robots: { index: false, follow: false } };

const SPORT = 'cfb';

async function setStatusAction(formData) {
  'use server';
  await requireAdmin();
  const playerId = Number(formData.get('player_id'));
  const status = String(formData.get('status') ?? '');
  const note = String(formData.get('note') ?? '').trim().slice(0, 200) || null;
  if (!Number.isInteger(playerId) || !STATUSES.includes(status)) return;
  const [p] = await sql`
    SELECT p.id FROM players p JOIN teams t ON t.id = p.current_team_id JOIN leagues l ON l.id = t.league_id
     WHERE p.id = ${playerId} AND l.slug = 'cfb'`;
  if (!p) return;
  const r = await setStatus({ sport: SPORT, playerId, status, note, source: 'admin', by: 'admin' });
  if (r.applied && r.changed && isBlocking(status)) {
    await sendSwapAlerts({ sport: SPORT, playerId, status, version: new Date(r.updatedAt).getTime() });
  }
  revalidatePath('/admin/player-status');
}

export default async function PlayerStatusPage({ searchParams }) {
  const q = String(((await searchParams) ?? {}).q ?? '').trim().slice(0, 80);
  const like = `%${q}%`;
  const rows = q.length >= 2 ? await sql`
    SELECT p.id, p.full_name, p."position", t.name AS team, ps.status, ps.note
      FROM players p
      JOIN teams t ON t.id = p.current_team_id
      JOIN leagues l ON l.id = t.league_id AND l.slug = 'cfb'
      LEFT JOIN player_status ps ON ps.player_id = p.id AND ps.sport = ${SPORT}
     WHERE p.full_name ILIKE ${like} OR t.name ILIKE ${like}
     ORDER BY p.full_name LIMIT 25` : [];
  const flagged = await sql`
    SELECT p.id, p.full_name, t.name AS team, ps.status, ps.note, ps.updated_at
      FROM player_status ps JOIN players p ON p.id = ps.player_id LEFT JOIN teams t ON t.id = p.current_team_id
     WHERE ps.sport = ${SPORT} AND ps.status <> 'active' ORDER BY ps.updated_at DESC LIMIT 100`;
  return (
    <main style={{ padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 20 }}>Player status - CFB</h1>
      <form method="get">
        <input name="q" defaultValue={q} placeholder="player or team" /> <button type="submit">Search</button>
      </form>
      {rows.map((r) => (
        <form key={r.id} action={setStatusAction} data-player={r.id} style={{ margin: '6px 0' }}>
          <input type="hidden" name="player_id" value={r.id} />
          <b>{r.full_name}</b> {r.position} - {r.team}{' '}
          <select name="status" defaultValue={r.status ?? 'active'}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>{' '}
          <input name="note" defaultValue={r.note ?? ''} placeholder="note" maxLength={200} />{' '}
          <button type="submit">Save</button>
        </form>
      ))}
      <h2 style={{ fontSize: 16 }}>Flagged now ({flagged.length})</h2>
      <ul data-flagged>
        {flagged.map((f) => <li key={f.id}>{f.full_name} ({f.team}) - {STATUS_LABEL[f.status]}{f.note ? ` - ${f.note}` : ''}</li>)}
      </ul>
    </main>
  );
}
