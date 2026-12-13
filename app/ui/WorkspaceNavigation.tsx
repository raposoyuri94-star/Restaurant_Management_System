'use client';

import Link from 'next/link';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import { useRef, useTransition } from 'react';

type IconName = 'reservations' | 'website' | 'more';
export function NavigationIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    reservations: <><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 11h16M8 15h3m-3 3h7"/></>,
    website: <><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>,
    more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  };
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function WorkspaceNavigation({ bookingUrl, logoutForm, mobile = false }: { bookingUrl: string; logoutForm?: React.ReactNode; mobile?: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const more = useRef<HTMLDetailsElement>(null);
  const day = params.get('date');
  const links = [
    { href: pathname === '/dashboard' || !day ? '/dashboard' : `/dashboard?date=${day}`, name: 'Reservas', icon: 'reservations' as const, active: pathname === '/dashboard' },
    { href: '/dashboard/website', name: 'Ligar ao site', icon: 'website' as const, active: pathname === '/dashboard/website' },
  ];
  const manage = [
    { href: '/dashboard/menu', name: 'Menu' },
    { href: '/dashboard/settings', name: 'Definições' },
    { href: '/dashboard/subscription', name: 'Subscrição' },
  ];
  const accountActive = manage.some(link => link.href === pathname);
  const current = (href: string) => (pathname === href ? 'page' : undefined);
  return <nav className={mobile ? 'mobile-navigation' : 'desktop-navigation'} aria-label={mobile ? 'Navegação rápida' : 'Painel do restaurante'}>
    {links.map(link => <Link key={link.name} href={link.href} className={link.active ? 'selected' : undefined} aria-current={link.active ? 'page' : undefined}>
      <NavigationIcon name={link.icon}/><span><strong>{link.name}</strong></span>
    </Link>)}
    {mobile ? <details ref={more} className="mobile-more" key={pathname + params.toString()} onKeyDown={event => { if (event.key === 'Escape' && more.current) { more.current.open = false; more.current.querySelector('summary')?.focus(); } }}>
      <summary className={accountActive ? 'selected' : undefined}><NavigationIcon name="more"/><span>Mais</span></summary>
      <div className="mobile-more-panel">
        {manage.map(link => <Link key={link.href} href={link.href} aria-current={current(link.href)}>{link.name}</Link>)}
        <a href={bookingUrl} target="_blank" rel="noreferrer">Ver página de reservas ↗</a>
        {logoutForm}
      </div>
    </details> : <>
      <p className="navigation-group">Restaurante</p>
      {manage.map(link => <Link key={link.href} href={link.href} className={pathname === link.href ? 'selected' : 'quiet'} aria-current={current(link.href)}>{link.name}</Link>)}
      <a className="quiet" href={bookingUrl} target="_blank" rel="noreferrer">Ver página de reservas ↗</a>
    </>}
  </nav>;
}

export function RefreshReservations() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <button type="button" className="secondary small" disabled={pending} aria-busy={pending} onClick={() => startTransition(() => router.refresh())}>{pending ? 'A actualizar…' : 'Actualizar reservas'}</button>;
}
