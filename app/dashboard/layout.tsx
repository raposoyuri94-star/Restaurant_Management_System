import { redirect } from 'next/navigation';
import { requireRestaurant } from '../../lib/auth';
import { database } from '../../lib/db';
import { getSubscription } from '../../lib/booking';
import { logout } from '../actions';
import { Brand, Credit } from '../ui/Brand';
import { WorkspaceNavigation } from '../ui/WorkspaceNavigation';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const r = await requireRestaurant();
  if (r.onboarding !== 'done') redirect('/onboarding');
  const sub = await getSubscription(database(), r.id);
  return (
    <div className="workspace restaurant-workspace">
      <a className="skip-link" href="#workspace-content">
        Ir para o conteúdo
      </a>
      <aside>
        <Brand href="/dashboard" />
        <span className="mobile-restaurant-name">{r.name}</span>
        <div className="restaurant">
          <span className="avatar">{r.name.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{r.name}</strong>
            <small>{sub?.status === 'active' ? 'Reservas online activas' : 'Reservas online pausadas'}</small>
          </div>
        </div>
        <WorkspaceNavigation bookingUrl={`/book/${r.slug}`} />
        <div className="sidebar-bottom">
          <form action={logout}>
            <button className="secondary small">Sair</button>
          </form>
          <Credit />
        </div>
      </aside>
      <div className="workspace-main" id="workspace-content" tabIndex={-1}>
        {r.status === 'suspended' && (
          <p className="banner error" role="alert">
            A sua conta está suspensa e as reservas online estão pausadas. Contacte a Nexzo agency para a reactivar.
          </p>
        )}
        {r.status === 'active' && sub?.status !== 'active' && (
          <p className="banner warning" role="alert">
            {sub?.started_at
              ? 'As reservas online estão pausadas. Contacte a Nexzo agency para as reactivar.'
              : 'As reservas online ficam activas quando a Nexzo agency activar o seu contrato. Pode já preparar tudo.'}
          </p>
        )}
        {children}
      </div>
      <WorkspaceNavigation
        mobile
        bookingUrl={`/book/${r.slug}`}
        logoutForm={
          <form action={logout}>
            <button className="secondary">Sair da conta</button>
          </form>
        }
      />
    </div>
  );
}
