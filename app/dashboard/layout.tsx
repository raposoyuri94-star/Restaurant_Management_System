import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireRestaurant } from '../../lib/auth';
import { database } from '../../lib/db';
import { getSubscription } from '../../lib/booking';
import { planById } from '../../lib/plans';
import { logout } from '../actions';
import { Brand, Credit } from '../ui/Brand';
import { NavLink } from '../ui/client';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const r = await requireRestaurant();
  if (r.onboarding !== 'done') redirect('/onboarding');
  const sub = getSubscription(database(), r.id);
  const plan = planById(sub?.plan);
  return (
    <div className="workspace">
      <aside>
        <Brand href="/dashboard" />
        <div className="restaurant">
          <span className="avatar">{r.name.slice(0, 1).toUpperCase()}</span>
          <div><strong>{r.name}</strong><small>{plan ? `${plan.name} plan` : 'No plan'}</small></div>
        </div>
        <nav aria-label="Workspace">
          <NavLink href="/dashboard" exact>Service</NavLink>
          <NavLink href="/dashboard/website">Website booking form</NavLink>
          <NavLink href="/dashboard/settings">Restaurant settings</NavLink>
          <NavLink href="/dashboard/subscription">Subscription</NavLink>
          <Link href={`/book/${r.slug}`} target="_blank">Public booking page ↗</Link>
        </nav>
        <div className="sidebar-bottom">
          <form action={logout}><button className="secondary small">Sign out</button></form>
          <Credit />
        </div>
      </aside>
      <div className="workspace-main">
        {r.status === 'suspended' && <p className="banner error" role="alert">Your account is suspended, so online booking is paused. Contact Nexzo agency to restore it.</p>}
        {r.status === 'active' && sub?.status !== 'active' && (
          <p className="banner warning" role="alert">
            Your subscription is {sub?.status === 'past_due' ? 'past due' : sub?.status ?? 'not active'}, so online booking is paused. <Link href="/dashboard/subscription">Manage subscription</Link>
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
