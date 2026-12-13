import { requireAdmin } from '../../../lib/auth';
import { adminLogout } from '../actions';
import { Brand } from '../../ui/Brand';
import { NavLink } from '../../ui/client';

export const metadata = { robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <div className="workspace admin">
      <aside>
        <Brand product="Administração da plataforma" href="/admin" />
        <nav aria-label="Administração da plataforma">
          <NavLink href="/admin" exact>Restaurantes</NavLink>
          <NavLink href="/admin/subscriptions">Subscrições</NavLink>
          <NavLink href="/admin/activity">Actividade da plataforma</NavLink>
          <NavLink href="/admin/operations">Estado do serviço</NavLink>
        </nav>
        <div className="sidebar-bottom">
          <small className="subtle">{admin.email}</small>
          <form action={adminLogout}><button className="secondary small">Sair</button></form>
        </div>
      </aside>
      <div className="workspace-main">{children}</div>
    </div>
  );
}
