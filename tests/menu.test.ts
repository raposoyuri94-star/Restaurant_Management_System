import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './database.ts';
import { createRestaurant } from '../lib/restaurants.ts';
import { getMenu, publicMenu, saveMenu, validateMenu, type Menu } from '../lib/menu.ts';

const menu = (): Menu => ({ categories: [{ id: 'breakfast', name: 'Pequeno-almoço', items: [{ id: 'toast', name: 'Tosta', description: 'Pão e abacate', price: 430, available: true, group: '' }] }] });
async function owner(db: Awaited<ReturnType<typeof testDatabase>>, email: string) {
  const id = await createRestaurant(db, { name: email.split('@')[0], email, password: 'a-long-password' });
  const row = await db.prepare('SELECT slug FROM restaurants WHERE id=?').get(id);
  return { id, slug: String(row!.slug) };
}

test('menu drafts stay private until published, with restaurant isolation and suspended-account protection', async () => {
  const db = await testDatabase();
  const one = await owner(db, 'menu-one@example.com');
  const two = await owner(db, 'menu-two@example.com');
  await saveMenu(db, one.id, menu(), 0, false, 'test');
  assert.equal(await publicMenu(db, one.slug), undefined);
  assert.equal((await getMenu(db, two.id)).draft.categories.length, 0);
  await saveMenu(db, one.id, menu(), 1, true, 'test');
  assert.equal((await publicMenu(db, one.slug))!.categories[0].items[0].price, 430);
  const changed = menu(); changed.categories[0].items[0].price = 500;
  await saveMenu(db, one.id, changed, 2, false, 'test');
  assert.equal((await publicMenu(db, one.slug))!.categories[0].items[0].price, 430);
  assert.equal((await getMenu(db, one.id)).draft.categories[0].items[0].price, 500);
  assert.equal(await publicMenu(db, two.slug), undefined);
  await db.prepare("UPDATE restaurants SET status='suspended' WHERE id=?").run(one.id);
  assert.equal(await publicMenu(db, one.slug), undefined);
});

test('menu revisions prevent stale saves and concurrent publication from overwriting edits', async () => {
  const db = await testDatabase(); const one = await owner(db, 'menu-race@example.com');
  const results = await Promise.allSettled([saveMenu(db, one.id, menu(), 0, true, 'test'), saveMenu(db, one.id, menu(), 0, true, 'test')]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await getMenu(db, one.id)).revision, 1);
  await assert.rejects(saveMenu(db, one.id, menu(), 0, false, 'test'), /noutro separador/);
});

test('menu validation rejects invalid prices, duplicate IDs, malformed documents and oversized input', () => {
  for (const price of [-1, NaN, Infinity, 1.001, 1000001, '430']) {
    const value = menu(); (value.categories[0].items[0] as unknown as { price: unknown }).price = price;
    assert.throws(() => validateMenu(value));
  }
  const duplicate = menu(); duplicate.categories[0].items.push({ ...duplicate.categories[0].items[0] });
  assert.throws(() => validateMenu(duplicate), /únicos/);
  assert.throws(() => validateMenu({ categories: null }));
  const invalid = menu(); invalid.categories[0].items[0].name = ' ';
  assert.throws(() => validateMenu(invalid));
  assert.throws(() => validateMenu({ categories: Array(31).fill(menu().categories[0]) }));
  assert.equal(validateMenu(menu()).categories[0].items[0].price, 430);
});
