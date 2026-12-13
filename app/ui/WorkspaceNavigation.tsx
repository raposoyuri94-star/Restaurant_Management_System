'use client';

import Link from 'next/link';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import { useRef, useTransition } from 'react';

type IconName = 'reservations' | 'tables' | 'website' | 'settings' | 'more';
export function NavigationIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    reservations: <><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 11h16M8 15h3m-3 3h7"/></>,
    tables: <><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 3h6M9 21h6M3 9v6m18-6v6"/></>,
    website: <><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>,
    settings: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></>,
    more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  };
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function WorkspaceNavigation({ bookingUrl, logoutForm, mobile = false }: { bookingUrl: string; logoutForm?: React.ReactNode; mobile?: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const more = useRef<HTMLDetailsElement>(null);
  const tableView = pathname === '/dashboard' && params.get('view') === 'tables';
  const serviceUrl = (view: string) => {
    const next = new URLSearchParams();
    for (const field of ['date', 'time']) { const value = params.get(field); if (value && pathname === '/dashboard') next.set(field, value); }
    if (view === 'tables') next.set('view', view);
    return '/dashboard' + (next.size ? '?' + next : '');
  };
  const links = [
    { href: serviceUrl('reservations'), name: 'Reservas', icon: 'reservations' as const, active: pathname === '/dashboard' && !tableView, description: 'Lista de clientes e chegadas' },
    { href: serviceUrl('tables'), name: 'Mesas', icon: 'tables' as const, active: tableView, description: 'Ocupação e disponibilidade' },
    { href: '/dashboard/website', name: 'Ligar ao site', icon: 'website' as const, active: pathname === '/dashboard/website', description: 'Formulário e link de reservas' },
  ];
  const accountActive = ['/dashboard/menu', '/dashboard/settings', '/dashboard/subscription'].includes(pathname);
  return <nav className={mobile ? 'mobile-navigation' : 'desktop-navigation'} aria-label={mobile ? 'Navegação rápida' : 'Painel do restaurante'}>
    {links.map(link => <Link key={link.name} href={link.href} className={link.active ? 'selected' : undefined} aria-current={link.active ? 'page' : undefined}>
      <NavigationIcon name={link.icon}/><span><strong>{link.name}</strong>{!mobile && <small>{link.description}</small>}</span>
    </Link>)}
    {mobile ? <details ref={more} className="mobile-more" key={pathname + params.toString()} onKeyDown={event => { if (event.key === 'Escape' && more.current) { more.current.open = false; more.current.querySelector('summary')?.focus(); } }}>
      <summary className={accountActive ? 'selected' : undefined}><NavigationIcon name="more"/><span>Mais</span></summary>
      <div className="mobile-more-panel">
        <strong>Gerir restaurante</strong>
        <Link href="/dashboard/menu" aria-current={pathname === '/dashboard/menu' ? 'page' : undefined}>Menu do restaurante</Link>
        <Link href="/dashboard/settings" aria-current={pathname === '/dashboard/settings' ? 'page' : undefined}>Definições do restaurante</Link>
        <Link href="/dashboard/subscription" aria-current={pathname === '/dashboard/subscription' ? 'page' : undefined}>Plano e subscrição</Link>
        <a href={bookingUrl} target="_blank" rel="noreferrer">Ver página dos clientes ↗</a>
        {logoutForm}
      </div>
    </details> : <>
      <p className="navigation-group">Restaurante</p>
      <Link href="/dashboard/menu" className={pathname === '/dashboard/menu' ? 'selected' : undefined} aria-current={pathname === '/dashboard/menu' ? 'page' : undefined}><NavigationIcon name="reservations"/><span><strong>Menu</strong><small>Pratos, preços e disponibilidade</small></span></Link>
      <Link href="/dashboard/settings" className={pathname === '/dashboard/settings' ? 'selected' : undefined} aria-current={pathname === '/dashboard/settings' ? 'page' : undefined}><NavigationIcon name="settings"/><span><strong>Definições</strong><small>Perfil, horários e regras</small></span></Link>
      <Link href="/dashboard/subscription" className={pathname === '/dashboard/subscription' ? 'selected' : undefined} aria-current={pathname === '/dashboard/subscription' ? 'page' : undefined}>Plano e subscrição</Link>
      <a href={bookingUrl} target="_blank" rel="noreferrer">Ver página dos clientes ↗</a>
    </>}
  </nav>;
}

export function RefreshReservations() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <button type="button" className="secondary small" disabled={pending} aria-busy={pending} onClick={() => startTransition(() => router.refresh())}>{pending ? 'A actualizar…' : 'Actualizar reservas'}</button>;
}
