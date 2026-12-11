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
          <p className="eyebrow">Restaurant reservations</p>
          <h1>Full tables.<br />Fewer phone calls<span className="brand-period">.</span></h1>
          <p className="lead">Take bookings from your own website, keep every table on one screen, and give your team a calm service.</p>
          <ol className="how">
            <li><strong>Set up your restaurant</strong><span>Profile, opening hours, tables and booking rules.</span></li>
            <li><strong>Add the booking form to your website</strong><span>Copy one snippet, or share your booking link.</span></li>
            <li><strong>Run the service</strong><span>Assign tables, seat guests and track no-shows.</span></li>
          </ol>
          <p className="from">Plans from <strong>{formatPrice(plans[0].price)}</strong> / month</p>
        </div>
        <Credit />
      </section>
      <section className="entry">
        <div className="tabs" role="tablist">
          <Link role="tab" aria-selected={signingUp} className={signingUp ? 'active' : ''} href="/?mode=signup">Create account</Link>
          <Link role="tab" aria-selected={!signingUp} className={!signingUp ? 'active' : ''} href="/?mode=login">Sign in</Link>
        </div>
        <h2>{signingUp ? 'Start taking bookings.' : 'Welcome back.'}</h2>
        <p className="subtle">{signingUp ? 'Create your restaurant account. Setup takes about five minutes.' : 'Sign in to your restaurant workspace.'}</p>
        {query.error && <p role="alert" className="notice error">{query.error}</p>}
        <form action={signingUp ? signup : login} className="stack">
          {signingUp && <label>Restaurant name<input name="name" placeholder="e.g. Casa do Mar" maxLength={100} required /></label>}
          <label>Email<input name="email" type="email" required autoComplete="email" maxLength={254} /></label>
          <label>Password<input name="password" type="password" minLength={10} maxLength={128} required autoComplete={signingUp ? 'new-password' : 'current-password'} />
            {signingUp && <small>At least 10 characters.</small>}
          </label>
          <button>{signingUp ? 'Create restaurant account' : 'Sign in'}</button>
        </form>
        <p className="fine">Each restaurant has its own private workspace.</p>
      </section>
    </main>
  );
}
