import Link from 'next/link';
import { database } from '../../lib/db';
import { resetTokenUsable } from '../../lib/passwords';
import { resetPasswordAction } from '../actions';
import { Brand } from '../ui/Brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Nova palavra-passe', robots: { index: false } };

/** Opened from the reset email. The token only ever travels in this link and the form below. */
export default async function Reset({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const token = query.token ?? '';
  const usable = await resetTokenUsable(database(), token);
  return (
    <main className="booking">
      <section className="booking-card narrow-card">
        <Brand />
        {usable ? (
          <>
            <h1 className="spaced">Escolha uma nova palavra-passe</h1>
            <p className="subtle">Depois de guardar, todas as sessões abertas da conta terminam.</p>
            {query.error && <p role="alert" className="notice error">{query.error}</p>}
            <form action={resetPasswordAction} className="stack">
              <input type="hidden" name="token" value={token} />
              <label>Nova palavra-passe<input name="password" type="password" minLength={10} maxLength={128} required autoComplete="new-password" /><small>Pelo menos 10 caracteres.</small></label>
              <label>Confirmar palavra-passe<input name="confirm" type="password" minLength={10} maxLength={128} required autoComplete="new-password" /></label>
              <button>Guardar palavra-passe</button>
            </form>
          </>
        ) : (
          <>
            <h1 className="spaced">Este link já não é válido</h1>
            <p className="subtle">Cada link funciona uma só vez e expira passado algum tempo. Peça um novo link com o seu email.</p>
            {query.error && <p role="alert" className="notice error">{query.error}</p>}
            <p><Link className="button" href="/?mode=forgot">Pedir um novo link</Link></p>
          </>
        )}
      </section>
    </main>
  );
}
