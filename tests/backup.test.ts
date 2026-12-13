import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { testDatabase } from './database.ts';
import { createRestaurant } from '../lib/restaurants.ts';
import { saveMenu } from '../lib/menu.ts';
import { snapshot, encryptBackup, decryptBackup, restoreSnapshot } from '../lib/backup.ts';

test('encrypted backups restore account and published menu data with matching checksums and reject tampering', async () => {
  const source = await testDatabase();
  const id = await createRestaurant(source, { name: 'Backup cafe', email: 'backup@example.com', password: 'a-long-password' });
  await saveMenu(source, id, { categories: [{ id: 'coffee', name: 'Café', items: [{ id: 'espresso', name: 'Espresso', description: '', price: 120, group: '', available: true }] }] }, 0, true, 'test');
  const original = await snapshot(source);
  const key = randomBytes(32);
  const encrypted = encryptBackup(original, key);
  assert.equal(encrypted.includes(Buffer.from('backup@example.com')), false);
  const decoded = decryptBackup(encrypted, key);
  assert.throws(() => decryptBackup(encrypted, randomBytes(32)));
  const tampered = Buffer.from(encrypted); tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptBackup(tampered, key));
  const target = await testDatabase();
  await restoreSnapshot(target, decoded);
  assert.deepEqual((await snapshot(target)).checksums, original.checksums);
  await assert.rejects(restoreSnapshot(target, decoded), /not empty/);
  const published = await target.prepare('SELECT published FROM restaurant_menus WHERE restaurant_id=?').get(id);
  assert.equal((published!.published as { categories: { name: string }[] }).categories[0].name, 'Café');
});
