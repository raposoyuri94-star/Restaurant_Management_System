import './style.css';
export const viewport = { themeColor: '#050505' };
export const metadata = {
  title: { default: 'Nexzo Reservations', template: '%s · Nexzo Reservations' },
  description: 'Online table bookings and service management for restaurants. A product by Nexzo agency.',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
