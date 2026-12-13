import { requireRestaurant } from '../../../lib/auth';
import { database } from '../../../lib/db';
import { getMenu } from '../../../lib/menu';
import { MenuEditor } from '../../ui/MenuEditor';
import { Notices } from '../../ui/Brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Menu do restaurante' };
export default async function MenuPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const restaurant = await requireRestaurant();
  const record = await getMenu(database(), restaurant.id);
  const query = await searchParams;
  return <main className="dashboard menu-dashboard">
    <header className="page-header"><div><p className="eyebrow">{restaurant.name}</p><h1>Menu do restaurante</h1><p className="subtle">Edite o menu e publique quando estiver pronto para o mostrar no site.</p></div></header>
    <Notices query={query} saved={query.saved === 'published' ? 'Menu publicado. O site apresenta as alterações ao actualizar a página.' : 'Rascunho guardado. O menu do site mantém-se até publicar.'} />
    <MenuEditor initial={record.draft} revision={record.revision} published={record.published !== null} key={record.revision} />
  </main>;
}
