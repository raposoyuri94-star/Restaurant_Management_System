import { redirect } from 'next/navigation';
import { currentAdmin } from '../../../lib/auth';
import { adminLogin } from '../actions';
import { Brand } from '../../ui/Brand';

export const dynamic = 'force-dynamic';
export const viewport = { themeColor: '#f6f7fb' };
export const metadata = { title: 'Platform admin', robots: { index: false } };

export default async function AdminLogin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  if (await currentAdmin()) redirect('/admin');
  return (
    <main className="booking">
      <section className="booking-card narrow-card">
        <Brand product="Platform admin" href="/admin/login" />
        <h1 className="spaced">Sign in</h1>
        <p className="subtle">For Nexzo agency staff only.</p>
        {query.error && <p role="alert" className="notice error">{query.error}</p>}
        <form action={adminLogin} className="stack">
          <label>Email<input name="email" type="email" required autoComplete="username" /></label>
          <label>Password<input name="password" type="password" required autoComplete="current-password" maxLength={128} /></label>
          <button>Sign in</button>
        </form>
      </section>
    </main>
  );
}
