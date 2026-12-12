import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Database } from '../lib/db.ts';
import { testDatabase } from './database.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect, hash, verify, UserError } from '../lib/db.ts';
import { book, checkAvailability, daySlots, assignTable, setStatus, getRestaurant, getHours, bookable } from '../lib/booking.ts';
import {
  createRestaurant,
  saveSetup,
  choosePlan,
  setSubscriptionStatus,
  advanceOnboarding,
  addTable,
  removeTable,
  setTableOnline,
  blockTable,
  unblockTable,
  blocksOn,
  saveBrand,
  startFirstPeriod,
  ownerSetSubscription,
  recordPayment,
} from '../lib/restaurants.ts';
import { getSubscription, expireSubscriptions } from '../lib/booking.ts';
import { hit, isLimited, clear, clientAddress } from '../lib/rate-limit.ts';
import { brandOf, brandVars, contrast, onColor, readableOn, widgetConfig, BRAND_DEFAULTS } from '../lib/brand.ts';
import { migrate } from '../lib/migrations.ts';

const NOW = new Date(2099, 0, 1, 10, 0); // Thursday 1 Jan 2099, 10:00 local
const DATE = '2099-01-02';
const rules = { slot_interval: 30, seating_minutes: 90, max_party: 8, max_days_ahead: 60, min_notice_minutes: 60 };

/** A fully onboarded, subscribed restaurant open 17:00–22:00 daily with the given tables. */
async function restaurant(db: Database, email: string, capacities: number[]) {
  const id = await createRestaurant(db, { name: email.split('@')[0], email, password: 'a-long-password' });
  await db.prepare('DELETE FROM tables WHERE restaurant_id=?').run(id);
  for (const [i, c] of capacities.entries())
    await db.prepare('INSERT INTO tables(restaurant_id,name,capacity) VALUES(?,?,?)').run(id, `T${i + 1}`, c);
  await saveSetup(
    db,
    id,
    Array.from({ length: 7 }, (_, weekday) => ({ weekday, open: '17:00', close: '22:00' })),
    rules,
    'test',
  );
  await choosePlan(db, id, 'starter', 'test');
  await setSubscriptionStatus(db, id, 'active', 'test');
  await advanceOnboarding(db, id, 'profile', 'done');
  return id;
}
const guest = { name: 'Ana', email: 'ana@example.com', date: DATE, time: '18:00', guests: 2 };

test('bookings respect tenants, capacity, overlap and freed tables', async () => {
  const db = await testDatabase();
  const one = await restaurant(db, 'one@example.com', [2]);
  const two = await restaurant(db, 'two@example.com', [4]);
  const first = await book(db, one, guest, NOW);
  assert.match(first.code, /^[A-Z2-9]{10}$/);
  await assert.rejects(async () => await book(db, one, { ...guest, time: '19:00' }, NOW), /Não há mesa/); // overlaps 18:00–19:30
  await assert.rejects(async () => await book(db, one, { ...guest, time: '17:00' }, NOW), /Não há mesa/); // 17:00–18:30 overlaps
  await assert.doesNotReject(async () => await book(db, two, guest, NOW)); // other restaurant unaffected
  await assert.doesNotReject(async () => await book(db, one, { ...guest, time: '19:30' }, NOW)); // back-to-back is fine
  await assert.rejects(async () => await book(db, one, { ...guest, guests: 3, time: '20:30' }, NOW), /Não há mesa/); // too big for a 2-top
  assert.ok(await setStatus(db, one, first.id, 'cancelled', 'staff'));
  await assert.doesNotReject(async () => await book(db, one, guest, NOW)); // cancelled booking released the table
  await db.close();
});

test('invalid requests are rejected with user-facing errors', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2]);
  for (const bad of [{ date: '2099-02-30' }, { guests: -1 }, { guests: 9 }, { time: '4pm' }, { email: 'nope' }, { name: ' ' }]) {
    await assert.rejects(async () => await book(db, id, { ...guest, ...bad }, NOW), UserError);
  }
  await assert.rejects(async () => await book(db, id, { ...guest, date: '2098-12-31' }, NOW), /já passou/);
  await assert.rejects(async () => await book(db, id, { ...guest, time: '21:00' }, NOW), /não está disponível/); // 21:00 + 90 min > 22:00 close
  await assert.rejects(async () => await book(db, id, { ...guest, date: '2099-06-01' }, NOW), /dias de antecedência/);
  await db.close();
});

test('slots follow opening hours, minimum notice and closed days', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2]);
  const r = (await getRestaurant(db, 'id', id))!;
  assert.deepEqual(daySlots(r, await getHours(db, id), DATE, NOW), [
    '17:00',
    '17:30',
    '18:00',
    '18:30',
    '19:00',
    '19:30',
    '20:00',
    '20:30',
  ]);
  assert.deepEqual(daySlots(r, await getHours(db, id), '2099-01-01', new Date(2099, 0, 1, 18, 10)), ['19:30', '20:00', '20:30']); // 60-min notice
  await saveSetup(db, id, [{ weekday: 1, open: '12:00', close: '15:00' }], rules, 'test'); // Mondays only
  assert.deepEqual(daySlots(r, await getHours(db, id), DATE, NOW), []); // DATE is a Friday
  await db.close();
});

test('unavailable times offer the nearest alternatives, then the next open day', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2]);
  const r = (await getRestaurant(db, 'id', id))!;
  await book(db, id, { ...guest, time: '18:30' }, NOW); // holds 17:30 → 19:30 starts
  const res = await checkAvailability(db, r, await getHours(db, id), { date: DATE, time: '18:30', guests: 2 }, NOW);
  assert.equal(res.available, false);
  if (!res.available)
    assert.deepEqual(
      res.alternatives.map((a) => a.time),
      ['17:00', '20:00', '20:30'],
    );
  for (const time of ['17:00', '20:00']) await book(db, id, { ...guest, time }, NOW);
  const full = await checkAvailability(db, r, await getHours(db, id), { date: DATE, time: '19:00', guests: 2 }, NOW);
  if (full.available) assert.fail('day should be full');
  assert.equal(full.alternatives[0].date, '2099-01-03');
  assert.equal(full.alternatives.length, 3);
  await db.close();
});

test('closed days explain why and point to the next open day', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2]);
  await saveSetup(db, id, [{ weekday: 1, open: '12:00', close: '15:00' }], rules, 'test'); // Mondays only
  const r = (await getRestaurant(db, 'id', id))!;
  const res = await checkAvailability(db, r, await getHours(db, id), { date: DATE, time: '13:00', guests: 2 }, NOW);
  if (res.available) assert.fail('closed');
  assert.match(res.reason, /fechado/);
  assert.deepEqual(
    res.alternatives.map((a) => a.date),
    ['2099-01-05', '2099-01-05', '2099-01-05'],
  );
  await db.close();
});

test('online booking stops when the subscription is inactive or the account is suspended', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2]);
  await setSubscriptionStatus(db, id, 'past_due', 'admin');
  await assert.rejects(async () => await book(db, id, guest, NOW), /não está a aceitar reservas online/);
  await setSubscriptionStatus(db, id, 'active', 'admin');
  await db.prepare("UPDATE restaurants SET status='suspended' WHERE id=?").run(id);
  assert.equal((await bookable(db, (await getRestaurant(db, 'id', id))!)).ok, false);
  await assert.rejects(async () => await book(db, id, guest, NOW), /não está a aceitar reservas online/);
  await db.close();
});

test('staff assign tables within capacity and without clashes', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2, 2, 6]);
  const [t1, t2, t6] = ((await db.prepare('SELECT id FROM tables WHERE restaurant_id=? ORDER BY id').all(id)) as { id: number }[]).map(
    (t) => t.id,
  );
  const a = await book(db, id, guest, NOW);
  const b = await book(db, id, guest, NOW);
  await assert.rejects(async () => await assignTable(db, id, a.id, t2, 'staff'), /já está reservada/);
  await assignTable(db, id, b.id, t6, 'staff');
  await assignTable(db, id, a.id, t2, 'staff');
  assert.equal(((await db.prepare('SELECT table_id FROM reservations WHERE id=?').get(a.id)) as { table_id: number }).table_id, t2);
  const big = await book(db, id, { ...guest, guests: 5, time: '20:00' }, NOW);
  await assert.rejects(async () => await assignTable(db, id, big.id, t1, 'staff'), /2 lugares/);
  const other = await restaurant(db, 'x@example.com', [2]);
  await assert.rejects(async () => await assignTable(db, other, a.id, t1, 'staff'), /não encontrada/); // tenant boundary
  await db.close();
});

test('booking outcomes follow the allowed transitions', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2]);
  const a = await book(db, id, guest, NOW);
  assert.equal(await setStatus(db, id, a.id, 'completed', 'staff'), false); // must be seated first
  assert.ok(await setStatus(db, id, a.id, 'seated', 'staff'));
  assert.equal(await setStatus(db, id, a.id, 'no_show', 'staff'), false);
  assert.ok(await setStatus(db, id, a.id, 'completed', 'staff'));
  await assert.doesNotReject(async () => await book(db, id, guest, NOW)); // completed visit frees the table
  const b = await book(db, id, { ...guest, time: '20:00' }, NOW);
  assert.ok(await setStatus(db, id, b.id, 'no_show', 'staff'));
  await assert.rejects(async () => await setStatus(db, id, b.id, 'deleted', 'staff'), UserError);
  await db.close();
});

test('confirmation is queued and activity is logged', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2]);
  const { id: res, code } = await book(db, id, guest, NOW);
  const note = (await db.prepare('SELECT recipient,status,body FROM notifications WHERE reservation_id=?').get(res)) as {
    recipient: string;
    status: string;
    body: string;
  };
  assert.equal(note.recipient, 'ana@example.com');
  assert.equal(note.status, 'queued');
  assert.match(note.body, new RegExp(code));
  const actions = ((await db.prepare('SELECT action FROM activity WHERE restaurant_id=? ORDER BY id').all(id)) as { action: string }[]).map(
    (a) => a.action,
  );
  assert.deepEqual(actions, [
    'restaurant.signed_up',
    'restaurant.setup_updated',
    'subscription.plan_chosen',
    'subscription.active',
    'reservation.created',
  ]);
  await db.close();
});

test('plan limits and table removal', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', Array(10).fill(2));
  await assert.rejects(async () => await addTable(db, id, 'Patio', 4, 'owner'), /até 10 mesas/);
  await assert.rejects(async () => await choosePlan(db, id, 'nope', 'owner'), /Escolha um plano/);
  await choosePlan(db, id, 'growth', 'owner');
  await addTable(db, id, 'Patio', 4, 'owner');
  await assert.rejects(async () => await choosePlan(db, id, 'starter', 'owner'), /tem 11/);
  const patio = ((await db.prepare("SELECT id FROM tables WHERE name='Patio'").get()) as { id: number }).id;
  await removeTable(db, id, patio, 'owner');
  await assert.rejects(async () => await removeTable(db, id, patio, 'owner'), /não encontrada/);
  await db.close();
});

test('passwords are salted and verified', () => {
  const value = hash('a-long-password');
  assert.ok(verify('a-long-password', value));
  assert.ok(!verify('wrong-password', value));
  assert.notEqual(value, hash('a-long-password'));
});

test('tables can be taken out of online booking or blocked for a period', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'r@example.com', [2, 2]);
  const [t1, t2] = ((await db.prepare('SELECT id FROM tables WHERE restaurant_id=? ORDER BY id').all(id)) as { id: number }[]).map(
    (t) => t.id,
  );
  const tableOf = async (res: number) =>
    ((await db.prepare('SELECT table_id FROM reservations WHERE id=?').get(res)) as { table_id: number }).table_id;

  // offline: skipped by online booking, still usable by staff
  await setTableOnline(db, id, t1, false, 'owner');
  const a = await book(db, id, guest, NOW);
  assert.equal(await tableOf(a.id), t2);
  await assert.rejects(async () => await book(db, id, guest, NOW), /Não há mesa/);
  await assignTable(db, id, a.id, t1, 'staff');
  await setTableOnline(db, id, t1, true, 'owner');

  // blocked period: no online booking, no staff moves onto it
  await blockTable(db, id, { tableId: t2, date: DATE, from: '18:00', to: '20:00', allDay: false, reason: 'Evento privado' }, 'owner');
  await assert.rejects(async () => await book(db, id, guest, NOW), /Não há mesa/); // t1 holds Ana, t2 blocked
  await assert.rejects(async () => await assignTable(db, id, a.id, t2, 'staff'), /indisponível/);
  await assert.doesNotReject(async () => await book(db, id, { ...guest, time: '20:00' }, NOW)); // after the block

  // a block can't hide an existing booking, and needs a sensible range
  await assert.rejects(
    async () => await blockTable(db, id, { tableId: t1, date: DATE, from: '17:00', to: '18:30', allDay: false, reason: '' }, 'owner'),
    /tem uma reserva/,
  );
  await assert.rejects(
    async () => await blockTable(db, id, { tableId: t1, date: DATE, from: '20:00', to: '19:00', allDay: false, reason: '' }, 'owner'),
    /posterior/,
  );

  // unblocking frees the table again
  const [block] = await blocksOn(db, id, DATE);
  assert.equal(block.reason, 'Evento privado');
  await unblockTable(db, id, block.id, 'owner');
  assert.equal((await blocksOn(db, id, DATE)).length, 0);

  // all-day blocks
  for (const tableId of [t1, t2])
    await blockTable(db, id, { tableId, date: '2099-01-03', from: '', to: '', allDay: true, reason: '' }, 'owner');
  await assert.rejects(async () => await book(db, id, { ...guest, date: '2099-01-03' }, NOW), /Não há mesa/);

  // tenant boundary
  const other = await restaurant(db, 'x@example.com', [2]);
  await assert.rejects(async () => await setTableOnline(db, other, t1, false, 'x'), /não encontrada/);
  await assert.rejects(async () => await unblockTable(db, other, (await blocksOn(db, id, '2099-01-03'))[0].id, 'x'), /não encontrado/);
  await db.close();
});

test('restaurants brand their booking button and page, and text stays readable', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'brand@example.com', [2]);
  assert.deepEqual(brandOf((await getRestaurant(db, 'id', id))!), BRAND_DEFAULTS);

  await saveBrand(db, id, { color: '#F5D90A', label: '  Reserve já  ', font: 'classic', corners: 'pill', background: 'dark' }, 'owner');
  const brand = brandOf((await getRestaurant(db, 'id', id))!);
  assert.deepEqual(brand, { color: '#f5d90a', label: 'Reserve já', font: 'classic', corners: 'pill', background: 'dark' });
  const vars = brandVars(brand);
  assert.equal(vars['--on-accent'], '#111111'); // dark text on a yellow button
  assert.equal(vars.colorScheme, 'dark');
  assert.match(widgetConfig(brand).css, /border-radius:999px/);
  assert.match(widgetConfig(brand).css, /Georgia/);

  // invalid input is refused and nothing changes
  await assert.rejects(async () => await saveBrand(db, id, { ...brand, color: 'red' }, 'owner'), UserError);
  await assert.rejects(async () => await saveBrand(db, id, { ...brand, label: ' ' }, 'owner'), /texto do botão/);
  await assert.rejects(async () => await saveBrand(db, id, { ...brand, background: 'neon' }, 'owner'), /fundo/);
  assert.equal(brandOf((await getRestaurant(db, 'id', id))!).color, '#f5d90a');

  // any colour, on any background, gives readable text and buttons
  for (const color of ['#ffffff', '#000000', '#f5d90a', '#3358ff', '#7fffd4', '#8b0000']) {
    assert.ok(contrast(color, onColor(color)) >= 4.5, color);
    for (const bg of ['#ffffff', '#fffdf8', '#17181c']) assert.ok(contrast(readableOn(color, bg), bg) >= 4.5, `${color} on ${bg}`);
  }
  await db.close();
});

test('concurrent requests on separate connections cannot reserve the last table twice', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'concurrent@example.com', [2]);
  const schema = (await db.prepare('SELECT current_schema() AS name').get())!.name;
  const other = connect(process.env.TEST_DATABASE_URL, { options: `-c search_path=${schema},public` });
  try {
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) => book(i % 2 ? db : other, id, { ...guest, name: `Guest ${i}` }, NOW)),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    for (const result of results) if (result.status === 'rejected') assert.ok(result.reason instanceof UserError);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM reservations WHERE restaurant_id=?').get(id))!.n, 1);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE restaurant_id=?').get(id))!.n, 1);
  } finally {
    await other.close();
    await db.close();
  }
});

test('staff blocks and public bookings serialize against each other', async () => {
  const db = await testDatabase();
  const id = await restaurant(db, 'block-race@example.com', [2]);
  const table = (await db.prepare('SELECT id FROM tables WHERE restaurant_id=?').get(id))!.id as number;
  const results = await Promise.allSettled([
    book(db, id, guest, NOW),
    blockTable(db, id, { tableId: table, date: DATE, from: '18:00', to: '20:00', allDay: false, reason: 'Private event' }, 'owner'),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(results.some((r) => r.status === 'rejected' && r.reason instanceof UserError));
  await db.close();
});

test('migrations are repeatable and failed transactions roll back', async () => {
  const db = await testDatabase();
  await migrate(db);
  await migrate(db);
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.prepare('INSERT INTO activity(actor,action,created_at) VALUES(?,?,?)').run('test', 'rollback', Date.now());
      throw new Error('Rollback test');
    }),
    /Rollback test/,
  );
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM activity').get())!.n, 0);
  await db.close();
});

test('database foreign keys reject cross-restaurant reservations', async () => {
  const db = await testDatabase();
  const one = await restaurant(db, 'first@example.com', [2]);
  const two = await restaurant(db, 'second@example.com', [2]);
  const table = (await db.prepare('SELECT id FROM tables WHERE restaurant_id=?').get(two))!.id;
  await assert.rejects(
    db
      .prepare('INSERT INTO reservations(restaurant_id,table_id,name,email,date,time,guests) VALUES(?,?,?,?,?,?,?)')
      .run(one, table, 'Guest', 'g@example.test', DATE, '18:00', 2),
    { code: '23503' },
  );
  await db.close();
});

test('subscriptions end on the renewal date unless a payment is recorded, and owners cannot restart them for free', async () => {
  const db = await testDatabase();
  const DAY = 86_400_000;
  const id = await createRestaurant(db, { name: 'Pago', email: 'pago@example.com', password: 'a-long-password' });
  await assert.rejects(async () => await startFirstPeriod(db, id, 'owner'), /Escolha primeiro um plano/);
  await choosePlan(db, id, 'starter', 'owner');

  // first month is free, once
  await startFirstPeriod(db, id, 'owner');
  await startFirstPeriod(db, id, 'owner'); // repeated click: no change
  const first = (await getSubscription(db, id))!;
  assert.equal(first.status, 'active');
  assert.ok(Math.abs(first.renews_at! - (Date.now() + 30 * DAY)) < 60_000);

  // cancelling and resuming keeps the same renewal date
  await ownerSetSubscription(db, id, 'cancelled', 'owner');
  await ownerSetSubscription(db, id, 'active', 'owner');
  assert.equal((await getSubscription(db, id))!.renews_at, first.renews_at);
  await assert.rejects(async () => await ownerSetSubscription(db, id, 'past_due', 'owner'), /desconhecido/);

  // the period ends: bookings stop and the owner can't restart it
  await db.prepare('UPDATE subscriptions SET renews_at=? WHERE restaurant_id=?').run(Date.now() - 1000, id);
  assert.equal((await getSubscription(db, id))!.status, 'past_due');
  await assert.rejects(async () => await startFirstPeriod(db, id, 'owner'), /precisa de ser renovada/);
  await assert.rejects(async () => await ownerSetSubscription(db, id, 'active', 'owner'), /período pago terminou/);
  const logged = await db.prepare("SELECT actor FROM activity WHERE restaurant_id=? AND action='subscription.past_due'").get(id);
  assert.equal(logged?.actor, 'system');

  // cancelled after the period: cannot resume either
  await recordPayment(db, id, 'admin');
  await ownerSetSubscription(db, id, 'cancelled', 'owner');
  await db.prepare('UPDATE subscriptions SET renews_at=? WHERE restaurant_id=?').run(Date.now() - 1000, id);
  await assert.rejects(async () => await ownerSetSubscription(db, id, 'active', 'owner'), /período pago terminou/);

  // the admin records payments: 30 days from today when lapsed, added on top when early
  const now = Date.now();
  await recordPayment(db, id, 'admin', now);
  const paid = (await getSubscription(db, id))!;
  assert.equal(paid.status, 'active');
  assert.equal(paid.renews_at, now + 30 * DAY);
  await recordPayment(db, id, 'admin', now);
  assert.equal((await getSubscription(db, id))!.renews_at, now + 60 * DAY);

  // the admin overview expires every lapsed subscription at once
  await db.prepare('UPDATE subscriptions SET renews_at=? WHERE restaurant_id=?').run(now - 1, id);
  await expireSubscriptions(db);
  assert.equal((await db.prepare('SELECT status FROM subscriptions WHERE restaurant_id=?').get(id))?.status, 'past_due');
  await db.close();
});

test('rate limits count attempts per window and read the address the proxy saw', () => {
  const t = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(hit('k', 3, 1000, t), false);
  assert.equal(isLimited('k', 3, t), true);
  assert.equal(hit('k', 3, 1000, t), true);
  assert.equal(isLimited('k', 3, t + 1000), false); // window over
  hit('j', 1, 1000, t);
  clear('j');
  assert.equal(isLimited('j', 1, t), false);
  assert.equal(clientAddress('6.6.6.6, 41.220.1.2', null), '41.220.1.2'); // a forged first entry is ignored
  assert.equal(clientAddress(null, '10.0.0.1'), '10.0.0.1');
  assert.equal(clientAddress(null, null), 'unknown');
});
