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
export const metadata = { title: 'Configure o seu restaurante' };

const STEPS = [
  { id: 'profile', label: 'Perfil do restaurante' },
  { id: 'setup', label: 'Horários, mesas e regras' },
  { id: 'plan', label: 'Escolher um plano' },
  { id: 'activate', label: 'Activar' },
] as const;

export default async function Onboarding({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  if (r.onboarding === 'done') redirect('/dashboard');
  const reached = ONBOARDING_STEPS.indexOf(r.onboarding);
  const asked = STEPS.findIndex((s) => s.id === query.step);
  const index = asked >= 0 && asked <= reached ? asked : reached;
  const step = STEPS[index].id;
  const db = database();
  const tables = await activeTables(db, r.id);
  const sub = await getSubscription(db, r.id);
  const plan = planById(sub?.plan);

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
          {step === 'plan' && (
            <>
              <h1>Escolha o seu plano.</h1>
              <p className="subtle">
                Todos os planos incluem a página de reservas, o formulário para o site e o painel de gestão. Pode mudar de plano a qualquer
                momento.
              </p>
              <Notices query={query} />
              <PlanPicker current={sub?.plan} back="/onboarding?step=plan" submit="Continuar" tableCount={tables.length} />
            </>
          )}
          {step === 'activate' && plan && (
            <>
              <h1>Active a sua subscrição.</h1>
              <p className="subtle">Após a activação, a sua página fica disponível e os clientes podem reservar mesas.</p>
              <Notices query={query} />
              <dl className="summary wide">
                <div>
                  <dt>Restaurante</dt>
                  <dd>{r.name}</dd>
                </div>
                <div>
                  <dt>Plano</dt>
                  <dd>
                    {plan.name} · <Link href="/onboarding?step=plan">alterar</Link>
                  </dd>
                </div>
                <div>
                  <dt>Preço</dt>
                  <dd>{formatPrice(plan.price)} / mês</dd>
                </div>
                <div>
                  <dt>Mesas</dt>
                  <dd>
                    {tables.length} de {plan.tables}
                  </dd>
                </div>
              </dl>
              <form action={activateSubscriptionAction} className="actions">
                <button>Activar subscrição</button>
              </form>
              <p className="fine">O primeiro mês é gratuito e não é cobrado nenhum pagamento nesta etapa. Antes da renovação, a Nexzo agency envia-lhe os dados de pagamento.</p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
