import './style.css';
export const viewport = { themeColor: '#050505' };
export const metadata = {
  title: { default: 'Nexzo Reservas', template: '%s · Nexzo Reservas' },
  description: 'Reservas de mesas online e gestão do serviço para restaurantes. Um produto da Nexzo agency.',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="pt-MZ"><body>{children}</body></html>;
}
