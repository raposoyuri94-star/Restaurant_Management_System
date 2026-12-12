import { requireRestaurant } from '../../../lib/auth';
import { database } from '../../../lib/db';
import { getSubscription } from '../../../lib/booking';
import { activeTables } from '../../../lib/restaurants';
import { planById, formatPrice } from '../../../lib/plans';
import { ownerSubscriptionAction } from '../../actions';
import { PlanPicker } from '../../ui/setup';
import { Notices } from '../../ui/Brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Subscrição' };

const STATUS: Record<string, string> = { active: 'Activa', inactive: 'Inactiva', past_due: 'Em atraso', cancelled: 'Cancelada' };
const day = (ms: number | null) =>
  ms ? new Date(ms).toLocaleDateString('pt-MZ', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';

export default async function SubscriptionPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  const db = database();
  const sub = await getSubscription(db, r.id);
  const plan = planById(sub?.plan);
  return (
    <main className="dashboard narrow">
      <header className="page-header">
        <div>
          <p className="eyebrow">Facturação</p>
          <h1>Subscrição</h1>
        </div>
      </header>
      <Notices query={query} saved="Subscrição actualizada." />
      <section className="panel">
        <dl className="summary wide">
          <div>
            <dt>Plano</dt>
            <dd>{plan?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>Estado</dt>
            <dd>
              <span className={`status sub-${sub?.status}`}>{STATUS[sub?.status ?? 'inactive']}</span>
            </dd>
          </div>
          <div>
            <dt>Preço</dt>
            <dd>{plan ? `${formatPrice(plan.price)} / mês` : '—'}</dd>
          </div>
          <div>
            <dt>{sub?.status === 'active' ? 'Renovação' : sub?.status === 'cancelled' ? 'Paga até' : 'Activa desde'}</dt>
            <dd>{day(sub?.status === 'active' || sub?.status === 'cancelled' ? sub.renews_at : (sub?.started_at ?? null))}</dd>
          </div>
        </dl>
        <form action={ownerSubscriptionAction} className="actions">
          {sub?.status === 'active' && (
            <button name="status" value="cancelled" className="secondary danger">
              Cancelar subscrição
            </button>
          )}
          {sub?.status === 'cancelled' && (sub.renews_at ?? 0) > Date.now() && (
            <button name="status" value="active">
              Reactivar subscrição
            </button>
          )}
        </form>
        {sub?.status === 'active' && (
          <p className="fine">
            O cancelamento pausa as reservas online imediatamente. As reservas existentes continuam na página de serviço.
          </p>
        )}
        {sub?.status === 'active' && (
          <p className="fine">Pague até à data de renovação para manter as reservas online. A Nexzo agency confirma cada pagamento.</p>
        )}
        {sub?.status === 'cancelled' && (sub.renews_at ?? 0) <= Date.now() && (
          <p className="fine">O período pago terminou. Contacte a Nexzo agency para reactivar as reservas online.</p>
        )}
        {sub?.status === 'past_due' && (
          <p className="fine">O pagamento está em atraso. Contacte a Nexzo agency para reactivar as reservas online.</p>
        )}
      </section>
      <section className="panel">
        <h2>Alterar plano</h2>
        <PlanPicker
          current={sub?.plan}
          back="/dashboard/subscription"
          submit="Mudar de plano"
          tableCount={(await activeTables(db, r.id)).length}
        />
      </section>
    </main>
  );
}
