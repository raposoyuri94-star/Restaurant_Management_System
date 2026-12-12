import Link from 'next/link';
import { redirect } from 'next/navigation';
import { signup, login } from './actions';
import { currentRestaurant } from '../lib/auth';
import { Brand, Credit } from './ui/Brand';
import { plans, formatPrice } from '../lib/plans';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  if (await currentRestaurant()) redirect('/dashboard');
  const signingUp = query.mode !== 'login';
  return (
    <main className="welcome">
      <section className="intro">
        <Brand />
        <div className="intro-copy">
          <p className="eyebrow">Reservas para restaurantes</p>
          <h1>Mesas cheias.<br />Menos chamadas<span className="brand-period">.</span></h1>
          <p className="lead">Receba reservas no seu site, acompanhe todas as mesas num só ecrã e organize o serviço da sua equipa.</p>
          <ol className="how">
            <li><strong>Configure o seu restaurante</strong><span>Perfil, horário de funcionamento, mesas e regras de reserva.</span></li>
            <li><strong>Adicione o formulário de reservas ao seu site</strong><span>Copie o código ou partilhe o link de reservas.</span></li>
            <li><strong>Organize o serviço</strong><span>Atribua mesas, receba clientes e acompanhe as faltas.</span></li>
          </ol>
          <p className="from">Planos a partir de <strong>{formatPrice(plans[0].price)}</strong> / mês</p>
        </div>
        <Credit />
      </section>
      <section className="entry">
        <div className="tabs" role="tablist">
          <Link role="tab" aria-selected={signingUp} className={signingUp ? 'active' : ''} href="/?mode=signup">Criar conta</Link>
          <Link role="tab" aria-selected={!signingUp} className={!signingUp ? 'active' : ''} href="/?mode=login">Entrar</Link>
        </div>
        <h2>{signingUp ? 'Comece a receber reservas.' : 'Bem-vindo de volta.'}</h2>
        <p className="subtle">{signingUp ? 'Crie a conta do seu restaurante. A configuração demora cerca de cinco minutos.' : 'Entre no painel do seu restaurante.'}</p>
        {query.error && <p role="alert" className="notice error">{query.error}</p>}
        <form action={signingUp ? signup : login} className="stack">
          {signingUp && <label>Nome do restaurante<input name="name" placeholder="Ex.: Casa do Mar" maxLength={100} required /></label>}
          <label>Email<input name="email" type="email" required autoComplete="email" maxLength={254} /></label>
          <label>Palavra-passe<input name="password" type="password" minLength={10} maxLength={128} required autoComplete={signingUp ? 'new-password' : 'current-password'} />
            {signingUp && <small>Pelo menos 10 caracteres.</small>}
          </label>
          <button>{signingUp ? 'Criar conta do restaurante' : 'Entrar'}</button>
        </form>
        <p className="fine">Cada restaurante tem o seu próprio painel privado.</p>
      </section>
    </main>
  );
}
