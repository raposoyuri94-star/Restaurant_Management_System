import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { testDatabase } from './database.ts';
import { hash, verify } from '../lib/db.ts';
import { createRestaurant } from '../lib/restaurants.ts';
import { importSqlite } from '../scripts/sqlite-import.ts';

test('imports legacy SQLite data without changing the source or overwriting PostgreSQL', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'nexzo-sqlite-import-'));
  const file = path.join(directory, 'source.sqlite');
  const source = new DatabaseSync(file);
  const password = hash('my-original-password');
  source.exec(`CREATE TABLE restaurants(id INTEGER PRIMARY KEY,name TEXT,slug TEXT,email TEXT,password TEXT);
    CREATE TABLE tables(id INTEGER PRIMARY KEY,restaurant_id INTEGER,name TEXT,capacity INTEGER);
    CREATE TABLE reservations(id INTEGER PRIMARY KEY,restaurant_id INTEGER,table_id INTEGER,name TEXT,email TEXT,date TEXT,time TEXT,guests INTEGER,status TEXT);`);
  source.prepare('INSERT INTO restaurants VALUES(?,?,?,?,?)').run(7, 'Café Antigo', 'cafe-antigo', 'old@example.test', password);
  source.exec(
    "INSERT INTO tables VALUES(22,7,'Esplanada',4); INSERT INTO reservations VALUES(31,7,22,'Ana','ana@example.test','2099-01-02','18:00',2,'confirmed');",
  );
  source.close();
  const before = readFileSync(file);
  const db = await testDatabase();
  try {
    const counts = await importSqlite(db, file);
    assert.equal(counts.restaurants, 1);
    assert.equal(counts.reservations, 1);
    const owner = await db.prepare('SELECT * FROM restaurants WHERE id=?').get(7);
    assert.equal(owner!.name, 'Café Antigo');
    assert.equal(owner!.onboarding, 'profile');
    assert.ok(verify('my-original-password', String(owner!.password)));
    const reservation = await db.prepare('SELECT * FROM reservations WHERE id=?').get(31);
    assert.equal(reservation!.table_id, 22);
    assert.equal(reservation!.duration, 90);
    assert.deepEqual(readFileSync(file), before);
    await assert.rejects(importSqlite(db, file), /destination must be empty/);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM reservations').get())!.n, 1);
    const next = await createRestaurant(db, { name: 'New', email: 'new@example.test', password: 'new-long-password' });
    assert.ok(next > 7);
    assert.deepEqual(readFileSync(file), before);
  } finally {
    await db.close();
    unlinkSync(file);
    rmdirSync(directory);
  }
});
