import { requireAdmin } from '../../../../lib/auth';
import { database } from '../../../../lib/db';
import { plans, formatPrice, planById } from '../../../../lib/plans';
import { adminSubscriptionAction } from '../../actions';
import { subscriptionLabel } from '../../../../lib/locale';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Subscrições' };

type Row = {
  id: number;
  name: string;
  email: string;
  plan: string | null;
  status: string | null;
  renews_at: number | null;
  updated_at: number | null;
};
const day = (ms: number | null) =>
  ms ? new Date(ms).toLocaleDateString('pt-MZ', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export default async function AdminSubscriptions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  await requireAdmin();
  const rows = (await database()
    .prepare(
      `SELECT r.id,r.name,r.email,s.plan,s.status,s.renews_at,s.updated_at
    FROM restaurants r LEFT JOIN subscriptions s ON s.restaurant_id=r.id ORDER BY (s.status='active') DESC, r.name LIMIT 500`,
    )
    .all()) as Row[];
  return (
    <main className="dashboard">
      <header className="page-header">
        <div>
          <p className="eyebrow">Plataforma</p>
          <h1>Subscrições</h1>
        </div>
      </header>
      {query.error && (
        <p className="notice error" role="alert">
          {query.error}
        </p>
      )}
      {query.saved && !query.error && (
        <p className="notice success" role="status">
          Subscrição actualizada.
        </p>
      )}
      <section className="panel">
        <p className="subtle">
          Altere o plano ou o estado de um restaurante. As reservas online só funcionam com a subscrição <strong>activa</strong>. Planos:{' '}
          {plans.map((p) => `${p.name} ${formatPrice(p.price)}`).join(' · ')}.
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Restaurante</th>
                <th>Actual</th>
                <th>Renovação</th>
                <th>Alterar</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    <small>{r.email}</small>
                  </td>
                  <td>
                    {planById(r.plan)?.name ?? '—'}
                    <small>{r.status ? subscriptionLabel(r.status) : 'Sem subscrição'}</small>
                  </td>
                  <td>
                    {r.status === 'active' ? day(r.renews_at) : '—'}
                    <small>Actualizada em {day(r.updated_at)}</small>
                  </td>
                  <td>
                    <form action={adminSubscriptionAction} className="assign">
                      <input type="hidden" name="id" value={r.id} />
                      <label className="sr-only" htmlFor={`plan-${r.id}`}>
                        Plano para {r.name}
                      </label>
                      <select id={`plan-${r.id}`} name="plan" defaultValue={r.plan ?? 'starter'}>
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <label className="sr-only" htmlFor={`status-${r.id}`}>
                        Estado de {r.name}
                      </label>
                      <select id={`status-${r.id}`} name="status" defaultValue={r.status ?? 'inactive'}>
                        <option value="active">Activa</option>
                        <option value="past_due">Em atraso</option>
                        <option value="cancelled">Cancelada</option>
                        <option value="inactive">Inactiva</option>
                      </select>
                      <button className="small secondary">Guardar</button>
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
