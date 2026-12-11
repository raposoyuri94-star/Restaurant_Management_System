import { requireAdmin } from '../../../../lib/auth';
import { database } from '../../../../lib/db';
import { plans, formatPrice, planById } from '../../../../lib/plans';
import { adminSubscriptionAction } from '../../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Subscriptions' };

type Row = { id: number; name: string; email: string; plan: string | null; status: string | null; renews_at: number | null; updated_at: number | null };
const day = (ms: number | null) => ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export default async function AdminSubscriptions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  await requireAdmin();
  const rows = database().prepare(`SELECT r.id,r.name,r.email,s.plan,s.status,s.renews_at,s.updated_at
    FROM restaurants r LEFT JOIN subscriptions s ON s.restaurant_id=r.id ORDER BY (s.status='active') DESC, r.name LIMIT 500`).all() as Row[];
  return (
    <main className="dashboard">
      <header className="page-header"><div><p className="eyebrow">Platform</p><h1>Subscriptions</h1></div></header>
      {query.error && <p className="notice error" role="alert">{query.error}</p>}
      {query.saved && !query.error && <p className="notice success" role="status">Subscription updated.</p>}
      <section className="panel">
        <p className="subtle">Change a restaurant’s plan or status. Online booking runs only while the status is <strong>active</strong>. Plans: {plans.map(p => `${p.name} ${formatPrice(p.price)}`).join(' · ')}.</p>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Restaurant</th><th>Current</th><th>Renews</th><th>Change</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td><strong>{r.name}</strong><small>{r.email}</small></td>
                  <td>{planById(r.plan)?.name ?? '—'}<small>{r.status ?? 'no subscription'}</small></td>
                  <td>{r.status === 'active' ? day(r.renews_at) : '—'}<small>Updated {day(r.updated_at)}</small></td>
                  <td>
                    <form action={adminSubscriptionAction} className="assign">
                      <input type="hidden" name="id" value={r.id} />
                      <label className="sr-only" htmlFor={`plan-${r.id}`}>Plan for {r.name}</label>
                      <select id={`plan-${r.id}`} name="plan" defaultValue={r.plan ?? 'starter'}>{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                      <label className="sr-only" htmlFor={`status-${r.id}`}>Status for {r.name}</label>
                      <select id={`status-${r.id}`} name="status" defaultValue={r.status ?? 'inactive'}>
                        <option value="active">Active</option><option value="past_due">Past due</option><option value="cancelled">Cancelled</option><option value="inactive">Inactive</option>
                      </select>
                      <button className="small secondary">Save</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
