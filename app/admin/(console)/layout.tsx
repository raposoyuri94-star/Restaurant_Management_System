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
        <Brand product="Platform admin" href="/admin" />
        <nav aria-label="Platform admin">
          <NavLink href="/admin" exact>Restaurants</NavLink>
          <NavLink href="/admin/subscriptions">Subscriptions</NavLink>
          <NavLink href="/admin/activity">Platform activity</NavLink>
        </nav>
        <div className="sidebar-bottom">
          <small className="subtle">{admin.email}</small>
          <form action={adminLogout}><button className="secondary small">Sign out</button></form>
        </div>
      </aside>
      <div className="workspace-main">{children}</div>
    </div>
  );
}
