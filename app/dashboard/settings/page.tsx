import { requireRestaurant } from '../../../lib/auth';
import { database } from '../../../lib/db';
import { getHours, getSubscription } from '../../../lib/booking';
import { activeTables } from '../../../lib/restaurants';
import { planById } from '../../../lib/plans';
import { ProfileForm, TablesEditor, HoursRulesForm } from '../../ui/setup';
import { Notices } from '../../ui/Brand';
import { changePasswordAction } from '../../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Definições do restaurante' };

const SAVED: Record<string, string> = {
  profile: 'Perfil guardado.',
  setup: 'Horários e regras de reserva guardados.',
  table: 'Mesas actualizadas.',
  password: 'Palavra-passe alterada. As sessões noutros dispositivos foram terminadas.',
};

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  const db = database();
  const back = '/dashboard/settings';
  return (
    <main className="dashboard narrow">
      <header className="page-header">
        <div>
          <p className="eyebrow">{r.name}</p>
          <h1>Definições do restaurante</h1>
        </div>
      </header>
      <Notices query={query} saved={SAVED[query.saved ?? ''] ?? 'Alterações guardadas.'} />
      <section className="panel">
        <h2>Perfil</h2>
        <ProfileForm restaurant={r} back={back} submit="Guardar perfil" />
      </section>
      <section className="panel">
        <TablesEditor tables={await activeTables(db, r.id)} back={back} limit={planById((await getSubscription(db, r.id))?.plan)?.tables} />
      </section>
      <section className="panel">
        <h2>Horários e regras de reserva</h2>
        <p className="subtle">As alterações aplicam-se às novas reservas. As reservas existentes mantêm o horário e a duração.</p>
        <HoursRulesForm restaurant={r} hours={await getHours(db, r.id)} back={back} submit="Guardar horários e regras" />
      </section>
      <section className="panel">
        <h2>Palavra-passe</h2>
        <p className="subtle">Ao alterar, as sessões abertas noutros dispositivos terminam e recebe um email de aviso em {r.email}.</p>
        <form action={changePasswordAction} className="stack">
          <label>Palavra-passe actual<input name="current" type="password" maxLength={128} required autoComplete="current-password" /></label>
          <div className="form-row">
            <label>Nova palavra-passe<input name="password" type="password" minLength={10} maxLength={128} required autoComplete="new-password" /></label>
            <label>Confirmar nova palavra-passe<input name="confirm" type="password" minLength={10} maxLength={128} required autoComplete="new-password" /></label>
          </div>
          <div className="actions"><button>Alterar palavra-passe</button></div>
        </form>
      </section>
    </main>
  );
}
