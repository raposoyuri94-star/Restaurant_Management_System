import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect, hash, verify, UserError } from '../lib/db.ts';
import { book, checkAvailability, daySlots, assignTable, setStatus, getRestaurant, getHours, bookable } from '../lib/booking.ts';
import { createRestaurant, saveSetup, choosePlan, setSubscriptionStatus, advanceOnboarding, addTable, removeTable, setTableOnline, blockTable, unblockTable, blocksOn, saveBrand } from '../lib/restaurants.ts';
import { brandOf, brandVars, contrast, onColor, readableOn, widgetConfig, BRAND_DEFAULTS } from '../lib/brand.ts';

const NOW = new Date(2099, 0, 1, 10, 0); // Thursday 1 Jan 2099, 10:00 local
const DATE = '2099-01-02';
const rules = { slot_interval: 30, seating_minutes: 90, max_party: 8, max_days_ahead: 60, min_notice_minutes: 60 };

/** A fully onboarded, subscribed restaurant open 17:00–22:00 daily with the given tables. */
function restaurant(db: DatabaseSync, email: string, capacities: number[]) {
  const id = createRestaurant(db, { name: email.split('@')[0], email, password: 'a-long-password' });
  db.prepare('DELETE FROM tables WHERE restaurant_id=?').run(id);
  capacities.forEach((c, i) => db.prepare('INSERT INTO tables(restaurant_id,name,capacity) VALUES(?,?,?)').run(id, `T${i + 1}`, c));
  saveSetup(db, id, Array.from({ length: 7 }, (_, weekday) => ({ weekday, open: '17:00', close: '22:00' })), rules, 'test');
  choosePlan(db, id, 'starter', 'test');
  setSubscriptionStatus(db, id, 'active', 'test');
  advanceOnboarding(db, id, 'profile', 'done');
  return id;
}
const guest = { name: 'Ana', email: 'ana@example.com', date: DATE, time: '18:00', guests: 2 };

test('bookings respect tenants, capacity, overlap and freed tables', () => {
  const db = connect(':memory:');
  const one = restaurant(db, 'one@example.com', [2]);
  const two = restaurant(db, 'two@example.com', [4]);
  const first = book(db, one, guest, NOW);
  assert.match(first.code, /^[A-Z2-9]{10}$/);
  assert.throws(() => book(db, one, { ...guest, time: '19:00' }, NOW), /Não há mesa/); // overlaps 18:00–19:30
  assert.throws(() => book(db, one, { ...guest, time: '17:00' }, NOW), /Não há mesa/); // 17:00–18:30 overlaps
  assert.doesNotThrow(() => book(db, two, guest, NOW)); // other restaurant unaffected
  assert.doesNotThrow(() => book(db, one, { ...guest, time: '19:30' }, NOW)); // back-to-back is fine
  assert.throws(() => book(db, one, { ...guest, guests: 3, time: '20:30' }, NOW), /Não há mesa/); // too big for a 2-top
  assert.ok(setStatus(db, one, first.id, 'cancelled', 'staff'));
  assert.doesNotThrow(() => book(db, one, guest, NOW)); // cancelled booking released the table
  db.close();
});

test('invalid requests are rejected with user-facing errors', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2]);
  for (const bad of [{ date: '2099-02-30' }, { guests: -1 }, { guests: 9 }, { time: '4pm' }, { email: 'nope' }, { name: ' ' }]) {
    assert.throws(() => book(db, id, { ...guest, ...bad }, NOW), UserError);
  }
  assert.throws(() => book(db, id, { ...guest, date: '2098-12-31' }, NOW), /já passou/);
  assert.throws(() => book(db, id, { ...guest, time: '21:00' }, NOW), /não está disponível/); // 21:00 + 90 min > 22:00 close
  assert.throws(() => book(db, id, { ...guest, date: '2099-06-01' }, NOW), /dias de antecedência/);
  db.close();
});

test('slots follow opening hours, minimum notice and closed days', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2]);
  const r = getRestaurant(db, 'id', id)!;
  assert.deepEqual(daySlots(r, getHours(db, id), DATE, NOW), ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30']);
  assert.deepEqual(daySlots(r, getHours(db, id), '2099-01-01', new Date(2099, 0, 1, 18, 10)), ['19:30', '20:00', '20:30']); // 60-min notice
  saveSetup(db, id, [{ weekday: 1, open: '12:00', close: '15:00' }], rules, 'test'); // Mondays only
  assert.deepEqual(daySlots(r, getHours(db, id), DATE, NOW), []); // DATE is a Friday
  db.close();
});

test('unavailable times offer the nearest alternatives, then the next open day', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2]);
  const r = getRestaurant(db, 'id', id)!;
  book(db, id, { ...guest, time: '18:30' }, NOW); // holds 17:30 → 19:30 starts
  const res = checkAvailability(db, r, getHours(db, id), { date: DATE, time: '18:30', guests: 2 }, NOW);
  assert.equal(res.available, false);
  if (!res.available) assert.deepEqual(res.alternatives.map(a => a.time), ['17:00', '20:00', '20:30']);
  ['17:00', '20:00'].forEach(time => book(db, id, { ...guest, time }, NOW));
  const full = checkAvailability(db, r, getHours(db, id), { date: DATE, time: '19:00', guests: 2 }, NOW);
  if (full.available) assert.fail('day should be full');
  assert.equal(full.alternatives[0].date, '2099-01-03');
  assert.equal(full.alternatives.length, 3);
  db.close();
});

test('closed days explain why and point to the next open day', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2]);
  saveSetup(db, id, [{ weekday: 1, open: '12:00', close: '15:00' }], rules, 'test'); // Mondays only
  const r = getRestaurant(db, 'id', id)!;
  const res = checkAvailability(db, r, getHours(db, id), { date: DATE, time: '13:00', guests: 2 }, NOW);
  if (res.available) assert.fail('closed');
  assert.match(res.reason, /fechado/);
  assert.deepEqual(res.alternatives.map(a => a.date), ['2099-01-05', '2099-01-05', '2099-01-05']);
  db.close();
});

test('online booking stops when the subscription is inactive or the account is suspended', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2]);
  setSubscriptionStatus(db, id, 'past_due', 'admin');
  assert.throws(() => book(db, id, guest, NOW), /não está a aceitar reservas online/);
  setSubscriptionStatus(db, id, 'active', 'admin');
  db.prepare("UPDATE restaurants SET status='suspended' WHERE id=?").run(id);
  assert.equal(bookable(db, getRestaurant(db, 'id', id)!).ok, false);
  assert.throws(() => book(db, id, guest, NOW), /não está a aceitar reservas online/);
  db.close();
});

test('staff assign tables within capacity and without clashes', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2, 2, 6]);
  const [t1, t2, t6] = (db.prepare('SELECT id FROM tables WHERE restaurant_id=? ORDER BY id').all(id) as { id: number }[]).map(t => t.id);
  const a = book(db, id, guest, NOW);
  const b = book(db, id, guest, NOW);
  assert.throws(() => assignTable(db, id, a.id, t2, 'staff'), /já está reservada/);
  assignTable(db, id, b.id, t6, 'staff');
  assignTable(db, id, a.id, t2, 'staff');
  assert.equal((db.prepare('SELECT table_id FROM reservations WHERE id=?').get(a.id) as { table_id: number }).table_id, t2);
  const big = book(db, id, { ...guest, guests: 5, time: '20:00' }, NOW);
  assert.throws(() => assignTable(db, id, big.id, t1, 'staff'), /2 lugares/);
  const other = restaurant(db, 'x@example.com', [2]);
  assert.throws(() => assignTable(db, other, a.id, t1, 'staff'), /não encontrada/); // tenant boundary
  db.close();
});

test('booking outcomes follow the allowed transitions', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2]);
  const a = book(db, id, guest, NOW);
  assert.equal(setStatus(db, id, a.id, 'completed', 'staff'), false); // must be seated first
  assert.ok(setStatus(db, id, a.id, 'seated', 'staff'));
  assert.equal(setStatus(db, id, a.id, 'no_show', 'staff'), false);
  assert.ok(setStatus(db, id, a.id, 'completed', 'staff'));
  assert.doesNotThrow(() => book(db, id, guest, NOW)); // completed visit frees the table
  const b = book(db, id, { ...guest, time: '20:00' }, NOW);
  assert.ok(setStatus(db, id, b.id, 'no_show', 'staff'));
  assert.throws(() => setStatus(db, id, b.id, 'deleted', 'staff'), UserError);
  db.close();
});

test('confirmation is queued and activity is logged', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2]);
  const { id: res, code } = book(db, id, guest, NOW);
  const note = db.prepare('SELECT recipient,status,body FROM notifications WHERE reservation_id=?').get(res) as { recipient: string; status: string; body: string };
  assert.equal(note.recipient, 'ana@example.com');
  assert.equal(note.status, 'queued');
  assert.match(note.body, new RegExp(code));
  const actions = (db.prepare('SELECT action FROM activity WHERE restaurant_id=? ORDER BY id').all(id) as { action: string }[]).map(a => a.action);
  assert.deepEqual(actions, ['restaurant.signed_up', 'restaurant.setup_updated', 'subscription.plan_chosen', 'subscription.active', 'reservation.created']);
  db.close();
});

test('plan limits and table removal', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', Array(10).fill(2));
  assert.throws(() => addTable(db, id, 'Patio', 4, 'owner'), /até 10 mesas/);
  assert.throws(() => choosePlan(db, id, 'nope', 'owner'), /Escolha um plano/);
  choosePlan(db, id, 'growth', 'owner');
  addTable(db, id, 'Patio', 4, 'owner');
  assert.throws(() => choosePlan(db, id, 'starter', 'owner'), /tem 11/);
  const patio = (db.prepare("SELECT id FROM tables WHERE name='Patio'").get() as { id: number }).id;
  removeTable(db, id, patio, 'owner');
  assert.throws(() => removeTable(db, id, patio, 'owner'), /não encontrada/);
  db.close();
});

test('a database from the previous version upgrades in place', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nexzo-'));
  const file = path.join(dir, 'old.sqlite');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE restaurants(id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
    CREATE TABLE tables(id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id), name TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity>0));
    CREATE TABLE reservations(id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id), table_id INTEGER NOT NULL REFERENCES tables(id), name TEXT NOT NULL, email TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, guests INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed');
    INSERT INTO restaurants VALUES(1,'Old','old','old@example.com','x');
    INSERT INTO tables VALUES(1,1,'Table 1',2);
    INSERT INTO reservations(restaurant_id,table_id,name,email,date,time,guests) VALUES(1,1,'Guest','g@example.com','2099-01-02','18:00',2);`);
  old.close();
  const db = connect(file);
  const r = getRestaurant(db, 'id', 1)!;
  assert.equal(r.onboarding, 'profile'); // existing owners are walked through the new setup
  assert.equal(r.seating_minutes, 90);
  const res = db.prepare('SELECT duration,phone,code FROM reservations WHERE id=1').get() as { duration: number; phone: string; code: string | null };
  assert.deepEqual({ ...res }, { duration: 90, phone: '', code: null });
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('passwords are salted and verified', () => {
  const value = hash('a-long-password');
  assert.ok(verify('a-long-password', value));
  assert.ok(!verify('wrong-password', value));
  assert.notEqual(value, hash('a-long-password'));
});

test('tables can be taken out of online booking or blocked for a period', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'r@example.com', [2, 2]);
  const [t1, t2] = (db.prepare('SELECT id FROM tables WHERE restaurant_id=? ORDER BY id').all(id) as { id: number }[]).map(t => t.id);
  const tableOf = (res: number) => (db.prepare('SELECT table_id FROM reservations WHERE id=?').get(res) as { table_id: number }).table_id;

  // offline: skipped by online booking, still usable by staff
  setTableOnline(db, id, t1, false, 'owner');
  const a = book(db, id, guest, NOW);
  assert.equal(tableOf(a.id), t2);
  assert.throws(() => book(db, id, guest, NOW), /Não há mesa/);
  assignTable(db, id, a.id, t1, 'staff');
  setTableOnline(db, id, t1, true, 'owner');

  // blocked period: no online booking, no staff moves onto it
  blockTable(db, id, { tableId: t2, date: DATE, from: '18:00', to: '20:00', allDay: false, reason: 'Evento privado' }, 'owner');
  assert.throws(() => book(db, id, guest, NOW), /Não há mesa/); // t1 holds Ana, t2 blocked
  assert.throws(() => assignTable(db, id, a.id, t2, 'staff'), /indisponível/);
  assert.doesNotThrow(() => book(db, id, { ...guest, time: '20:00' }, NOW)); // after the block

  // a block can't hide an existing booking, and needs a sensible range
  assert.throws(() => blockTable(db, id, { tableId: t1, date: DATE, from: '17:00', to: '18:30', allDay: false, reason: '' }, 'owner'), /tem uma reserva/);
  assert.throws(() => blockTable(db, id, { tableId: t1, date: DATE, from: '20:00', to: '19:00', allDay: false, reason: '' }, 'owner'), /posterior/);

  // unblocking frees the table again
  const [block] = blocksOn(db, id, DATE);
  assert.equal(block.reason, 'Evento privado');
  unblockTable(db, id, block.id, 'owner');
  assert.equal(blocksOn(db, id, DATE).length, 0);

  // all-day blocks
  for (const tableId of [t1, t2]) blockTable(db, id, { tableId, date: '2099-01-03', from: '', to: '', allDay: true, reason: '' }, 'owner');
  assert.throws(() => book(db, id, { ...guest, date: '2099-01-03' }, NOW), /Não há mesa/);

  // tenant boundary
  const other = restaurant(db, 'x@example.com', [2]);
  assert.throws(() => setTableOnline(db, other, t1, false, 'x'), /não encontrada/);
  assert.throws(() => unblockTable(db, other, blocksOn(db, id, '2099-01-03')[0].id, 'x'), /não encontrado/);
  db.close();
});

test('restaurants brand their booking button and page, and text stays readable', () => {
  const db = connect(':memory:');
  const id = restaurant(db, 'brand@example.com', [2]);
  assert.deepEqual(brandOf(getRestaurant(db, 'id', id)!), BRAND_DEFAULTS);

  saveBrand(db, id, { color: '#F5D90A', label: '  Reserve já  ', font: 'classic', corners: 'pill', background: 'dark' }, 'owner');
  const brand = brandOf(getRestaurant(db, 'id', id)!);
  assert.deepEqual(brand, { color: '#f5d90a', label: 'Reserve já', font: 'classic', corners: 'pill', background: 'dark' });
  const vars = brandVars(brand);
  assert.equal(vars['--on-accent'], '#111111'); // dark text on a yellow button
  assert.equal(vars.colorScheme, 'dark');
  assert.match(widgetConfig(brand).css, /border-radius:999px/);
  assert.match(widgetConfig(brand).css, /Georgia/);

  // invalid input is refused and nothing changes
  assert.throws(() => saveBrand(db, id, { ...brand, color: 'red' }, 'owner'), UserError);
  assert.throws(() => saveBrand(db, id, { ...brand, label: ' ' }, 'owner'), /texto do botão/);
  assert.throws(() => saveBrand(db, id, { ...brand, background: 'neon' }, 'owner'), /fundo/);
  assert.equal(brandOf(getRestaurant(db, 'id', id)!).color, '#f5d90a');

  // any colour, on any background, gives readable text and buttons
  for (const color of ['#ffffff', '#000000', '#f5d90a', '#3358ff', '#7fffd4', '#8b0000']) {
    assert.ok(contrast(color, onColor(color)) >= 4.5, color);
    for (const bg of ['#ffffff', '#fffdf8', '#17181c']) assert.ok(contrast(readableOn(color, bg), bg) >= 4.5, `${color} on ${bg}`);
  }
  db.close();
});
