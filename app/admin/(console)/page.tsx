import Link from 'next/link';
import { requireAdmin } from '../../../lib/auth';
import { database } from '../../../lib/db';
import { today, addDays, expireSubscriptions } from '../../../lib/booking';
import { planById } from '../../../lib/plans';
import { setRestaurantStatusAction } from '../actions';
import { subscriptionLabel, accountLabel, onboardingLabel } from '../../../lib/locale';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Restaurantes' };

type Row = {
  id: number;
  name: string;
  slug: string;
  email: string;
  status: string;
  onboarding: string;
  created_at: number;
  plan: string | null;
  sub_status: string | null;
  tables: number;
  upcoming: number;
};

export default async function AdminRestaurants({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  await requireAdmin();
  const db = database();
  await expireSubscriptions(db);
  const t = today();
  const search = (query.q ?? '').trim().slice(0, 100);
  const rows = (await db
    .prepare(
      `SELECT r.id,r.name,r.slug,r.email,r.status,r.onboarding,r.created_at, s.plan, s.status AS sub_status,
      (SELECT COUNT(*) FROM tables t WHERE t.restaurant_id=r.id AND t.archived=0) AS tables,
      (SELECT COUNT(*) FROM reservations x WHERE x.restaurant_id=r.id AND x.date>=? AND x.status IN ('confirmed','seated')) AS upcoming
    FROM restaurants r LEFT JOIN subscriptions s ON s.restaurant_id=r.id
    WHERE (?='' OR r.name LIKE '%'||?||'%' OR r.email LIKE '%'||?||'%')
    ORDER BY r.id DESC LIMIT 200`,
    )
    .all(t, search, search, search)) as Row[];
  const totals = (await db
    .prepare(
      `SELECT
      (SELECT COUNT(*) FROM restaurants) AS restaurants,
      (SELECT COUNT(*) FROM subscriptions WHERE status='active') AS active,
      (SELECT COUNT(*) FROM restaurants WHERE onboarding<>'done') AS onboarding,
      (SELECT COUNT(*) FROM reservations WHERE date>=?) AS bookings`,
    )
    .get(addDays(t, -30))) as Record<string, number>;
  const mrr = ((await db.prepare("SELECT plan FROM subscriptions WHERE status='active'").all()) as { plan: string }[]).reduce(
    (n, s) => n + (planById(s.plan)?.price ?? 0),
    0,
  );

  return (
    <main className="dashboard">
      <header className="page-header">
        <div>
          <p className="eyebrow">Plataforma</p>
          <h1>Restaurantes</h1>
        </div>
      </header>
      {query.saved && (
        <p className="notice success" role="status">
          Restaurante actualizado.
        </p>
      )}
      <section className="stats">
        <div>
          <span>Restaurantes</span>
          <strong>{totals.restaurants}</strong>
          <small>{totals.onboarding} em configuração</small>
        </div>
        <div>
          <span>Subscrições activas</span>
          <strong>{totals.active}</strong>
          <small>Restaurantes com subscrição activa</small>
        </div>
        <div>
          <span>Receita mensal</span>
          <strong>
            {mrr.toLocaleString('pt-MZ').replace(/,/g, ' ')}
            <em> MT</em>
          </strong>
          <small>Dos planos activos</small>
        </div>
        <div>
          <span>Reservas</span>
          <strong>{totals.bookings}</strong>
          <small>Últimos 30 dias e futuras</small>
        </div>
      </section>
      <section className="panel">
        <form className="toolbar">
          <label>
            Pesquisar
            <input name="q" defaultValue={search} placeholder="Nome ou email" />
          </label>
          <button className="secondary">Pesquisar</button>
          {search && (
            <Link className="text-link" href="/admin">
              Limpar
            </Link>
          )}
        </form>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Restaurante</th>
                <th>Plano</th>
                <th>Configuração</th>
                <th>Mesas</th>
                <th>Futuras</th>
                <th>Conta</th>
                <th>
                  <span className="sr-only">Acções</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    <small>{r.email}</small>
                    <small>
                      <Link href={`/book/${r.slug}`} target="_blank">
                        Página de reservas ↗
                      </Link>
                    </small>
                  </td>
                  <td>
                    {planById(r.plan)?.name ?? '—'}
                    <small>{r.sub_status ? subscriptionLabel(r.sub_status) : 'Sem subscrição'}</small>
                  </td>
                  <td>{onboardingLabel(r.onboarding)}</td>
                  <td>{r.tables}</td>
                  <td>{r.upcoming}</td>
                  <td>
                    <span className={`status ${r.status === 'active' ? 'confirmed' : 'cancelled'}`}>{accountLabel(r.status)}</span>
                  </td>
                  <td>
                    <form action={setRestaurantStatusAction}>
                      <input type="hidden" name="id" value={r.id} />
                      {r.status === 'active' ? (
                        <button name="status" value="suspended" className="text-button danger">
                          Suspender
                        </button>
                      ) : (
                        <button name="status" value="active" className="small">
                          Reactivar
                        </button>
                      )}
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="empty">
              <p>Nenhum restaurante encontrado.</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
