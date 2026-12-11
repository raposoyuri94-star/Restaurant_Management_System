import Link from 'next/link';
import { requireAdmin } from '../../../../lib/auth';
import { database } from '../../../../lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Platform activity' };

type Row = { id: number; restaurant_id: number | null; restaurant: string | null; actor: string; action: string; detail: string; created_at: number };
const GROUPS = ['restaurant', 'subscription', 'reservation', 'table'];

export default async function AdminActivity({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  await requireAdmin();
  const group = GROUPS.includes(query.type ?? '') ? query.type! : '';
  const rows = database().prepare(`SELECT a.*, r.name AS restaurant FROM activity a LEFT JOIN restaurants r ON r.id=a.restaurant_id
    WHERE (?='' OR a.action LIKE ?||'.%') ORDER BY a.id DESC LIMIT 200`).all(group, group) as Row[];
  return (
    <main className="dashboard">
      <header className="page-header"><div><p className="eyebrow">Platform</p><h1>Platform activity</h1></div></header>
      <nav className="filters" aria-label="Filter activity">
        <Link href="/admin/activity" className={!group ? 'active' : ''}>All</Link>
        {GROUPS.map(g => <Link key={g} href={`/admin/activity?type=${g}`} className={group === g ? 'active' : ''}>{g[0].toUpperCase() + g.slice(1)}s</Link>)}
      </nav>
      <section className="panel">
        {rows.length === 0 ? <div className="empty"><p>No activity yet.</p></div> : (
          <ol className="feed">
            {rows.map(a => (
              <li key={a.id}>
                <time dateTime={new Date(a.created_at).toISOString()}>{new Date(a.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time>
                <span className={`tag ${a.action.split('.')[0]}`}>{a.action.replace('.', ' · ').replace(/_/g, ' ')}</span>
                <span><strong>{a.restaurant ?? 'Platform'}</strong>{a.detail && ` — ${a.detail}`}<small>by {a.actor.replace(/^admin:/, "")}{a.actor.startsWith("admin:") && " (platform admin)"}</small></span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
