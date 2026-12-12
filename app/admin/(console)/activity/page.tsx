import Link from 'next/link';
import { requireAdmin } from '../../../../lib/auth';
import { database } from '../../../../lib/db';
import { activityGroups, activityLabel } from '../../../../lib/locale';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Actividade da plataforma' };

type Row = {
  id: number;
  restaurant_id: number | null;
  restaurant: string | null;
  actor: string;
  action: string;
  detail: string;
  created_at: number;
};
const GROUPS = ['restaurant', 'subscription', 'reservation', 'table'];

export default async function AdminActivity({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  await requireAdmin();
  const group = GROUPS.includes(query.type ?? '') ? query.type! : '';
  const rows = (await database()
    .prepare(
      `SELECT a.*, r.name AS restaurant FROM activity a LEFT JOIN restaurants r ON r.id=a.restaurant_id
    WHERE (?='' OR a.action LIKE ?||'.%') ORDER BY a.id DESC LIMIT 200`,
    )
    .all(group, group)) as Row[];
  return (
    <main className="dashboard">
      <header className="page-header">
        <div>
          <p className="eyebrow">Plataforma</p>
          <h1>Actividade da plataforma</h1>
        </div>
      </header>
      <nav className="filters" aria-label="Filtrar actividade">
        <Link href="/admin/activity" className={!group ? 'active' : ''}>
          Todas
        </Link>
        {GROUPS.map((g) => (
          <Link key={g} href={`/admin/activity?type=${g}`} className={group === g ? 'active' : ''}>
            {activityGroups[g]}
          </Link>
        ))}
      </nav>
      <section className="panel">
        {rows.length === 0 ? (
          <div className="empty">
            <p>Ainda não há actividade.</p>
          </div>
        ) : (
          <ol className="feed">
            {rows.map((a) => (
              <li key={a.id}>
                <time dateTime={new Date(a.created_at).toISOString()}>
                  {new Date(a.created_at).toLocaleString('pt-MZ', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </time>
                <span className={`tag ${a.action.split('.')[0]}`}>{activityLabel(a.action)}</span>
                <span>
                  <strong>{a.restaurant ?? 'Plataforma'}</strong>
                  {a.detail && ` — ${a.detail}`}
                  <small>
                    por {a.actor === 'guest' ? 'cliente' : a.actor.replace(/^admin:/, '')}
                    {a.actor.startsWith('admin:') && ' (administrador da plataforma)'}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
