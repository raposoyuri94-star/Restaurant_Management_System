import { requireRestaurant } from '../../../lib/auth';
import { database } from '../../../lib/db';
import { getSubscription } from '../../../lib/booking';
import { activeTables } from '../../../lib/restaurants';
import { planById, formatPrice } from '../../../lib/plans';
import { ownerSubscriptionAction } from '../../actions';
import { PlanPicker } from '../../ui/setup';
import { Notices } from '../../ui/Brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Subscription' };

const STATUS: Record<string, string> = { active: 'Active', inactive: 'Not active', past_due: 'Past due', cancelled: 'Cancelled' };
const day = (ms: number | null) => ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';

export default async function SubscriptionPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  const db = database();
  const sub = getSubscription(db, r.id);
  const plan = planById(sub?.plan);
  return (
    <main className="dashboard narrow">
      <header className="page-header">
        <div><p className="eyebrow">Billing</p><h1>Subscription</h1></div>
      </header>
      <Notices query={query} saved="Subscription updated." />
      <section className="panel">
        <dl className="summary wide">
          <div><dt>Plan</dt><dd>{plan?.name ?? '—'}</dd></div>
          <div><dt>Status</dt><dd><span className={`status sub-${sub?.status}`}>{STATUS[sub?.status ?? 'inactive']}</span></dd></div>
          <div><dt>Price</dt><dd>{plan ? `${formatPrice(plan.price)} / month` : '—'}</dd></div>
          <div><dt>{sub?.status === 'active' ? 'Renews' : 'Active since'}</dt><dd>{day(sub?.status === 'active' ? sub.renews_at : sub?.started_at ?? null)}</dd></div>
        </dl>
        <form action={ownerSubscriptionAction} className="actions">
          {sub?.status === 'active' && <button name="status" value="cancelled" className="secondary danger">Cancel subscription</button>}
          {sub?.status === 'cancelled' && <button name="status" value="active">Resume subscription</button>}
        </form>
        {sub?.status === 'active' && <p className="fine">Cancelling pauses online booking straight away. Existing reservations stay on your Service page.</p>}
        {sub?.status === 'past_due' && <p className="fine">Your payment is overdue. Contact Nexzo agency to restore online booking.</p>}
      </section>
      <section className="panel">
        <h2>Change plan</h2>
        <PlanPicker current={sub?.plan} back="/dashboard/subscription" submit="Switch plan" tableCount={activeTables(db, r.id).length} />
      </section>
    </main>
  );
}
