import Link from 'next/link';
import { requireAdmin } from '../../../lib/auth';
import { database } from '../../../lib/db';
import { today, addDays } from '../../../lib/booking';
import { planById } from '../../../lib/plans';
import { setRestaurantStatusAction } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Restaurants' };

type Row = { id: number; name: string; slug: string; email: string; status: string; onboarding: string; created_at: number; plan: string | null; sub_status: string | null; tables: number; upcoming: number };

export default async function AdminRestaurants({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  await requireAdmin();
  const db = database();
  const t = today();
  const search = (query.q ?? '').trim().slice(0, 100);
  const rows = db.prepare(`SELECT r.id,r.name,r.slug,r.email,r.status,r.onboarding,r.created_at, s.plan, s.status AS sub_status,
      (SELECT COUNT(*) FROM tables t WHERE t.restaurant_id=r.id AND t.archived=0) AS tables,
      (SELECT COUNT(*) FROM reservations x WHERE x.restaurant_id=r.id AND x.date>=? AND x.status IN ('confirmed','seated')) AS upcoming
    FROM restaurants r LEFT JOIN subscriptions s ON s.restaurant_id=r.id
    WHERE (?='' OR r.name LIKE '%'||?||'%' OR r.email LIKE '%'||?||'%')
    ORDER BY r.id DESC LIMIT 200`).all(t, search, search, search) as Row[];
  const totals = db.prepare(`SELECT
      (SELECT COUNT(*) FROM restaurants) AS restaurants,
      (SELECT COUNT(*) FROM subscriptions WHERE status='active') AS active,
      (SELECT COUNT(*) FROM restaurants WHERE onboarding<>'done') AS onboarding,
      (SELECT COUNT(*) FROM reservations WHERE date>=?) AS bookings`).get(addDays(t, -30)) as Record<string, number>;
  const mrr = (db.prepare("SELECT plan FROM subscriptions WHERE status='active'").all() as { plan: string }[]).reduce((n, s) => n + (planById(s.plan)?.price ?? 0), 0);

  return (
    <main className="dashboard">
      <header className="page-header"><div><p className="eyebrow">Platform</p><h1>Restaurants</h1></div></header>
      {query.saved && <p className="notice success" role="status">Restaurant updated.</p>}
      <section className="stats">
        <div><span>Restaurants</span><strong>{totals.restaurants}</strong><small>{totals.onboarding} still onboarding</small></div>
        <div><span>Active subscriptions</span><strong>{totals.active}</strong><small>Paying restaurants</small></div>
        <div><span>Monthly revenue</span><strong>{mrr.toLocaleString('en-GB').replace(/,/g, ' ')}<em> MT</em></strong><small>From active plans</small></div>
        <div><span>Bookings</span><strong>{totals.bookings}</strong><small>Last 30 days and upcoming</small></div>
      </section>
      <section className="panel">
        <form className="toolbar">
          <label>Search<input name="q" defaultValue={search} placeholder="Name or email" /></label>
          <button className="secondary">Search</button>
          {search && <Link className="text-link" href="/admin">Clear</Link>}
        </form>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Restaurant</th><th>Plan</th><th>Setup</th><th>Tables</th><th>Upcoming</th><th>Account</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td><strong>{r.name}</strong><small>{r.email}</small><small><Link href={`/book/${r.slug}`} target="_blank">Booking page ↗</Link></small></td>
                  <td>{planById(r.plan)?.name ?? '—'}<small>{r.sub_status ?? 'no subscription'}</small></td>
                  <td>{r.onboarding === 'done' ? 'Complete' : `At ${r.onboarding}`}</td>
                  <td>{r.tables}</td>
                  <td>{r.upcoming}</td>
                  <td><span className={`status ${r.status === 'active' ? 'confirmed' : 'cancelled'}`}>{r.status}</span></td>
                  <td>
                    <form action={setRestaurantStatusAction}>
                      <input type="hidden" name="id" value={r.id} />
                      {r.status === 'active'
                        ? <button name="status" value="suspended" className="text-button danger">Suspend</button>
                        : <button name="status" value="active" className="small">Reactivate</button>}
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <div className="empty"><p>No restaurants found.</p></div>}
        </div>
      </section>
    </main>
  );
}
