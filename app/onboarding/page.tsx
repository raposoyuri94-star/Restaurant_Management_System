import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireRestaurant } from '../../lib/auth';
import { database, ONBOARDING_STEPS } from '../../lib/db';
import { getHours } from '../../lib/booking';
import { activeTables, advanceOnboarding } from '../../lib/restaurants';
import { logout } from '../actions';
import { Brand, Notices } from '../ui/Brand';
import { ProfileForm, TablesEditor, HoursRulesForm } from '../ui/setup';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Configure o seu restaurante' };

const STEPS = [
  { id: 'profile', label: 'Perfil do restaurante' },
  { id: 'setup', label: 'Horários, mesas e regras' },
] as const;

export default async function Onboarding({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  if (r.onboarding === 'done') redirect('/dashboard');
  // Plans and activation are now arranged by contract with the Nexzo agency, so accounts that stopped there are finished.
  if (r.onboarding === 'plan' || r.onboarding === 'activate') {
    await advanceOnboarding(database(), r.id, r.onboarding, 'done');
    redirect('/dashboard?welcome=1');
  }
  const reached = ONBOARDING_STEPS.indexOf(r.onboarding);
  const asked = STEPS.findIndex((s) => s.id === query.step);
  const index = asked >= 0 && asked <= reached ? asked : reached;
  const step = STEPS[index].id;
  const db = database();
  const tables = await activeTables(db, r.id);

  return (
    <div className="onboarding">
      <header className="topbar">
        <Brand />
        <form action={logout}>
          <button className="text-button">Sair</button>
        </form>
      </header>
      <main className="onboarding-main">
        <ol className="progress" aria-label="Progresso da configuração">
          {STEPS.map((s, i) => (
            <li key={s.id} className={i === index ? 'current' : i < reached ? 'done' : ''}>
              {i <= reached && i !== index ? (
                <Link href={`/onboarding?step=${s.id}`}>
                  <span>{i < reached ? '✓' : i + 1}</span>
                  {s.label}
                </Link>
              ) : (
                <>
                  <span>{i + 1}</span>
                  {s.label}
                </>
              )}
            </li>
          ))}
        </ol>
        <section className="card onboarding-card">
          <p className="eyebrow">
            Etapa {index + 1} de {STEPS.length}
          </p>
          {step === 'profile' && (
            <>
              <h1>Apresente aos clientes o restaurante {r.name}.</h1>
              <p className="subtle">Estes dados aparecem na página de reservas e nas confirmações dos clientes.</p>
              <Notices query={query} />
              <ProfileForm restaurant={r} back="/onboarding?step=profile" submit="Guardar e continuar" />
            </>
          )}
          {step === 'setup' && (
            <>
              <h1>Quando podem os clientes reservar?</h1>
              <p className="subtle">Configure as mesas, o horário de funcionamento e as regras de reserva. Pode alterar tudo mais tarde.</p>
              <Notices query={query} saved="Mesas actualizadas." />
              <TablesEditor tables={tables} back="/onboarding?step=setup" />
              <hr />
              <HoursRulesForm restaurant={r} hours={await getHours(db, r.id)} back="/onboarding?step=setup" submit="Guardar e continuar" />
            </>
          )}
        </section>
      </main>
    </div>
  );
}
