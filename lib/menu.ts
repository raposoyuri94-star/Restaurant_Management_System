import { type Database, UserError, log } from './db.ts';

export type MenuItem = { id: string; name: string; description: string; price: number; available: boolean; group: string };
export type MenuCategory = { id: string; name: string; items: MenuItem[] };
export type Menu = { categories: MenuCategory[] };
export type MenuRecord = { draft: Menu; published: Menu | null; revision: number; updated_at: number; published_at: number | null };
export const emptyMenu = (): Menu => ({ categories: [] });

/** A bounded public document; prices are numeric MZN, never HTML or executable code. */
export function validateMenu(value: unknown): Menu {
  if (!value || typeof value !== 'object') throw new UserError('Menu inválido.');
  const categories = (value as Menu).categories;
  if (!Array.isArray(categories) || categories.length > 30) throw new UserError('O menu permite até 30 categorias.');
  const ids = new Set<string>();
  let total = 0;
  const id = (value: unknown) => {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(value) || ids.has(value)) throw new UserError('Os identificadores do menu devem ser únicos.');
    ids.add(value);
    return value;
  };
  const text = (value: unknown, max: number, required = false) => {
    if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new UserError('Preencha os nomes e respeite os limites dos campos.');
    return value.trim();
  };
  return { categories: categories.map(category => {
    if (!category || !Array.isArray(category.items)) throw new UserError('Categoria inválida.');
    total += category.items.length;
    if (total > 500) throw new UserError('O menu permite até 500 pratos.');
    return { id: id(category.id), name: text(category.name, 80, true), items: category.items.map(item => {
      if (!item || typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price < 0 || item.price > 1000000 || Math.abs(item.price * 100 - Math.round(item.price * 100)) > 0.000001)
        throw new UserError('Introduza um preço válido em MT, com até duas casas decimais.');
      if (typeof item.available !== 'boolean') throw new UserError('Disponibilidade inválida.');
      return { id: id(item.id), name: text(item.name, 120, true), description: text(item.description, 1000), price: item.price, available: item.available, group: text(item.group, 80) };
    }) };
  }) };
}

export async function getMenu(db: Database, restaurantId: number): Promise<MenuRecord> {
  return await db.prepare('SELECT draft,published,revision,updated_at,published_at FROM restaurant_menus WHERE restaurant_id=?').get(restaurantId) as MenuRecord | undefined
    ?? { draft: emptyMenu(), published: null, revision: 0, updated_at: 0, published_at: null };
}

export async function saveMenu(db: Database, restaurantId: number, value: unknown, revision: number, publish: boolean, actor: string) {
  const menu = validateMenu(value);
  if (!Number.isSafeInteger(revision) || revision < 0) throw new UserError('Versão do menu inválida. Recarregue a página.');
  return db.transaction(async tx => {
    const current = await getMenu(tx, restaurantId);
    if (current.revision !== revision) throw new UserError('O menu foi alterado noutro separador. Recarregue a página antes de editar.');
    const now = Date.now();
    await tx.prepare(`INSERT INTO restaurant_menus(restaurant_id,draft,published,revision,updated_at,published_at)
      VALUES(?,?,?,1,?,?) ON CONFLICT(restaurant_id) DO UPDATE SET draft=excluded.draft,published=excluded.published,
      revision=restaurant_menus.revision+1,updated_at=excluded.updated_at,published_at=excluded.published_at`)
      .run(restaurantId, JSON.stringify(menu), publish ? JSON.stringify(menu) : current.published ? JSON.stringify(current.published) : null, now, publish ? now : current.published_at);
    await log(tx, restaurantId, actor, publish ? 'menu.published' : 'menu.draft_saved', `${menu.categories.length} categorias`);
  }, restaurantId);
}

/** Only the published menu is exposed. Restaurant IDs, drafts and customer data stay private. */
export async function publicMenu(db: Database, slug: string) {
  const row = await db.prepare(`SELECT m.published,m.revision,m.published_at FROM restaurant_menus m
    JOIN restaurants r ON r.id=m.restaurant_id WHERE r.slug=? AND r.status='active' AND m.published IS NOT NULL`).get(slug);
  if (!row) return undefined;
  const menu = row.published as Menu;
  return { ...menu, currency: 'MZN', updatedAt: row.published_at };
}

