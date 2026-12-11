import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireRestaurant } from '../../lib/auth';
import { database, ONBOARDING_STEPS } from '../../lib/db';
import { getHours, getSubscription } from '../../lib/booking';
import { activeTables } from '../../lib/restaurants';
import { planById, formatPrice } from '../../lib/plans';
import { activateSubscriptionAction, logout } from '../actions';
import { Brand, Notices } from '../ui/Brand';
import { ProfileForm, TablesEditor, HoursRulesForm, PlanPicker } from '../ui/setup';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Set up your restaurant' };

const STEPS = [
  { id: 'profile', label: 'Restaurant profile' },
  { id: 'setup', label: 'Hours, tables & rules' },
  { id: 'plan', label: 'Choose a plan' },
  { id: 'activate', label: 'Activate' },
] as const;

export default async function Onboarding({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  if (r.onboarding === 'done') redirect('/dashboard');
  const reached = ONBOARDING_STEPS.indexOf(r.onboarding);
  const asked = STEPS.findIndex(s => s.id === query.step);
  const index = asked >= 0 && asked <= reached ? asked : reached;
  const step = STEPS[index].id;
  const db = database();
  const tables = activeTables(db, r.id);
  const sub = getSubscription(db, r.id);
  const plan = planById(sub?.plan);

  return (
    <div className="onboarding">
      <header className="topbar">
        <Brand />
        <form action={logout}><button className="text-button">Sign out</button></form>
      </header>
      <main className="onboarding-main">
        <ol className="progress" aria-label="Setup progress">
          {STEPS.map((s, i) => (
            <li key={s.id} className={i === index ? 'current' : i < reached ? 'done' : ''}>
              {i <= reached && i !== index ? <Link href={`/onboarding?step=${s.id}`}><span>{i < reached ? '✓' : i + 1}</span>{s.label}</Link> : <><span>{i + 1}</span>{s.label}</>}
            </li>
          ))}
        </ol>
        <section className="card onboarding-card">
          <p className="eyebrow">Step {index + 1} of {STEPS.length}</p>
          {step === 'profile' && <>
            <h1>Tell guests about {r.name}.</h1>
            <p className="subtle">This appears on your booking page and in guest confirmations.</p>
            <Notices query={query} />
            <ProfileForm restaurant={r} back="/onboarding?step=profile" submit="Save and continue" />
          </>}
          {step === 'setup' && <>
            <h1>When can guests book?</h1>
            <p className="subtle">Set your tables first, then your opening hours and booking rules. You can change all of this later.</p>
            <Notices query={query} saved="Tables updated." />
            <TablesEditor tables={tables} back="/onboarding?step=setup" />
            <hr />
            <HoursRulesForm restaurant={r} hours={getHours(db, r.id)} back="/onboarding?step=setup" submit="Save and continue" />
          </>}
          {step === 'plan' && <>
            <h1>Choose your plan.</h1>
            <p className="subtle">Every plan includes your booking page, the website booking form and the reservation dashboard. Change plans anytime.</p>
            <Notices query={query} />
            <PlanPicker current={sub?.plan} back="/onboarding?step=plan" submit="Continue" tableCount={tables.length} />
          </>}
          {step === 'activate' && plan && <>
            <h1>Activate your subscription.</h1>
            <p className="subtle">Once active, your booking page goes live and guests can reserve tables.</p>
            <Notices query={query} />
            <dl className="summary wide">
              <div><dt>Restaurant</dt><dd>{r.name}</dd></div>
              <div><dt>Plan</dt><dd>{plan.name} · <Link href="/onboarding?step=plan">change</Link></dd></div>
              <div><dt>Price</dt><dd>{formatPrice(plan.price)} / month</dd></div>
              <div><dt>Tables</dt><dd>{tables.length} of {plan.tables}</dd></div>
            </dl>
            <form action={activateSubscriptionAction} className="actions">
              <button>Activate subscription</button>
            </form>
            <p className="fine">No payment is taken in this step.</p>
          </>}
        </section>
      </main>
    </div>
  );
}
