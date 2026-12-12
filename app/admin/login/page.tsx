import { redirect } from 'next/navigation';
import { currentAdmin } from '../../../lib/auth';
import { adminLogin } from '../actions';
import { Brand } from '../../ui/Brand';

export const dynamic = 'force-dynamic';
export const viewport = { themeColor: '#f6f7fb' };
export const metadata = { title: 'Administração da plataforma', robots: { index: false } };

export default async function AdminLogin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  if (await currentAdmin()) redirect('/admin');
  return (
    <main className="booking">
      <section className="booking-card narrow-card">
        <Brand product="Administração da plataforma" href="/admin/login" />
        <h1 className="spaced">Entrar</h1>
        <p className="subtle">Apenas para a equipa da Nexzo agency.</p>
        {query.error && <p role="alert" className="notice error">{query.error}</p>}
        <form action={adminLogin} className="stack">
          <label>Email<input name="email" type="email" required autoComplete="username" /></label>
          <label>Palavra-passe<input name="password" type="password" required autoComplete="current-password" maxLength={128} /></label>
          <button>Entrar</button>
        </form>
      </section>
    </main>
  );
}
