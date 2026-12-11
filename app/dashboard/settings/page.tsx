import { requireRestaurant } from '../../../lib/auth';
import { database } from '../../../lib/db';
import { getHours, getSubscription } from '../../../lib/booking';
import { activeTables } from '../../../lib/restaurants';
import { planById } from '../../../lib/plans';
import { ProfileForm, TablesEditor, HoursRulesForm } from '../../ui/setup';
import { Notices } from '../../ui/Brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Restaurant settings' };

const SAVED: Record<string, string> = { profile: 'Profile saved.', setup: 'Hours and booking rules saved.', table: 'Tables updated.' };

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  const db = database();
  const back = '/dashboard/settings';
  return (
    <main className="dashboard narrow">
      <header className="page-header">
        <div><p className="eyebrow">{r.name}</p><h1>Restaurant settings</h1></div>
      </header>
      <Notices query={query} saved={SAVED[query.saved ?? ''] ?? 'Changes saved.'} />
      <section className="panel">
        <h2>Profile</h2>
        <ProfileForm restaurant={r} back={back} submit="Save profile" />
      </section>
      <section className="panel">
        <TablesEditor tables={activeTables(db, r.id)} back={back} limit={planById(getSubscription(db, r.id)?.plan)?.tables} />
      </section>
      <section className="panel">
        <h2>Hours and booking rules</h2>
        <p className="subtle">Changes apply to new bookings. Existing bookings keep their time and length.</p>
        <HoursRulesForm restaurant={r} hours={getHours(db, r.id)} back={back} submit="Save hours and rules" />
      </section>
    </main>
  );
}
