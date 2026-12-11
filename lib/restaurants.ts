import type { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { UserError, hash, log, ONBOARDING_STEPS, type Hours, type OnboardingStep, type SubscriptionStatus, type Table } from './db.ts';
import { validTime, toMinutes, today, getSubscription, type Rules } from './booking.ts';
import { planById } from './plans.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = 86_400_000;

export function validateCredentials(email: string, password: string) {
  if (!EMAIL.test(email) || email.length > 254 || password.length < 10 || password.length > 128) {
    throw new UserError('Use a valid email and a password of 10–128 characters.');
  }
}

/** Creates the owner account with default dinner hours and six starter tables. Returns the restaurant id. */
export function createRestaurant(db: DatabaseSync, input: { name: string; email: string; password: string }) {
  const name = input.name.trim();
  if (!name || name.length > 100) throw new UserError('Enter a restaurant name (up to 100 characters).');
  validateCredentials(input.email, input.password);
  const slug = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'restaurant') + '-' + randomBytes(3).toString('hex');
  db.exec('BEGIN IMMEDIATE');
  try {
    let id: number;
    try {
      id = Number(db.prepare("INSERT INTO restaurants(name,slug,email,password,onboarding,created_at) VALUES(?,?,?,?,'profile',?)").run(name, slug, input.email, hash(input.password), Date.now()).lastInsertRowid);
    } catch {
      throw new UserError('Unable to create account. Try a different email.');
    }
    const hours = db.prepare('INSERT INTO opening_hours(restaurant_id,weekday,open,close) VALUES(?,?,?,?)');
    for (let weekday = 0; weekday < 7; weekday++) hours.run(id, weekday, '17:00', '22:30');
    const table = db.prepare('INSERT INTO tables(restaurant_id,name,capacity) VALUES(?,?,?)');
    [2, 2, 4, 4, 6, 6].forEach((capacity, i) => table.run(id, `Table ${i + 1}`, capacity));
    log(db, id, input.email, 'restaurant.signed_up', name);
    db.exec('COMMIT');
    return id;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Moves onboarding forward to `to`, never backwards. */
export function advanceOnboarding(db: DatabaseSync, restaurantId: number, current: OnboardingStep, to: OnboardingStep) {
  if (ONBOARDING_STEPS.indexOf(to) > ONBOARDING_STEPS.indexOf(current)) {
    db.prepare('UPDATE restaurants SET onboarding=? WHERE id=?').run(to, restaurantId);
  }
}

export function saveProfile(db: DatabaseSync, restaurantId: number, input: { name: string; phone: string; address: string; website: string }, actor: string) {
  const name = input.name.trim(), phone = input.phone.trim(), address = input.address.trim();
  let website = input.website.trim();
  if (!name || name.length > 100) throw new UserError('Enter a restaurant name (up to 100 characters).');
  if (phone.length > 30 || !/^[+\d\s().-]*$/.test(phone)) throw new UserError('Enter a valid phone number.');
  if (address.length > 200) throw new UserError('Keep the address under 200 characters.');
  if (website) {
    if (!/^https?:\/\//i.test(website)) website = 'https://' + website;
    try { const url = new URL(website); if (!url.hostname.includes('.')) throw new Error(); website = url.toString(); }
    catch { throw new UserError('Enter a valid website address, e.g. https://yourrestaurant.co.mz'); }
    if (website.length > 200) throw new UserError('Website address is too long.');
  }
  db.prepare('UPDATE restaurants SET name=?,phone=?,address=?,website=? WHERE id=?').run(name, phone, address, website, restaurantId);
  log(db, restaurantId, actor, 'restaurant.profile_updated', name);
}

export const RULE_LIMITS = {
  slot_interval: [15, 30, 60],
  seating_minutes: { min: 30, max: 300 },
  max_party: { min: 1, max: 30 },
  max_days_ahead: { min: 1, max: 365 },
  min_notice_minutes: { min: 0, max: 2880 },
} as const;

/** Replaces opening hours (missing weekday = closed) and booking rules. */
export function saveSetup(db: DatabaseSync, restaurantId: number, hours: Hours[], rules: Rules, actor: string) {
  for (const h of hours) {
    if (!validTime(h.open) || !validTime(h.close) || toMinutes(h.close) <= toMinutes(h.open)) {
      throw new UserError('Each open day needs a closing time after its opening time (same day).');
    }
    if (toMinutes(h.close) - toMinutes(h.open) < rules.seating_minutes) {
      throw new UserError('Each open day must be at least as long as one seating.');
    }
  }
  const within = (v: number, { min, max }: { min: number; max: number }) => Number.isInteger(v) && v >= min && v <= max;
  if (!(RULE_LIMITS.slot_interval as readonly number[]).includes(rules.slot_interval)
    || !within(rules.seating_minutes, RULE_LIMITS.seating_minutes) || rules.seating_minutes % 15
    || !within(rules.max_party, RULE_LIMITS.max_party)
    || !within(rules.max_days_ahead, RULE_LIMITS.max_days_ahead)
    || !within(rules.min_notice_minutes, RULE_LIMITS.min_notice_minutes)) {
    throw new UserError('Check the booking rules: seatings of 30–300 minutes (15-minute steps), parties of 1–30, up to 365 days ahead.');
  }
  if (!activeTables(db, restaurantId).length) throw new UserError('Add at least one table before continuing.');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM opening_hours WHERE restaurant_id=?').run(restaurantId);
    const insert = db.prepare('INSERT INTO opening_hours(restaurant_id,weekday,open,close) VALUES(?,?,?,?)');
    for (const h of hours) insert.run(restaurantId, h.weekday, h.open, h.close);
    db.prepare('UPDATE restaurants SET slot_interval=?,seating_minutes=?,max_party=?,max_days_ahead=?,min_notice_minutes=? WHERE id=?')
      .run(rules.slot_interval, rules.seating_minutes, rules.max_party, rules.max_days_ahead, rules.min_notice_minutes, restaurantId);
    log(db, restaurantId, actor, 'restaurant.setup_updated', `${hours.length} open days · ${rules.seating_minutes}-min seatings`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export const activeTables = (db: DatabaseSync, restaurantId: number) =>
  db.prepare('SELECT id,name,capacity FROM tables WHERE restaurant_id=? AND archived=0 ORDER BY id').all(restaurantId) as Table[];

export function addTable(db: DatabaseSync, restaurantId: number, name: string, capacity: number, actor: string) {
  name = name.trim();
  if (!name || name.length > 40 || !Number.isInteger(capacity) || capacity < 1 || capacity > 30) throw new UserError('Give the table a name (up to 40 characters) and 1–30 seats.');
  const plan = planById(getSubscription(db, restaurantId)?.plan);
  const count = activeTables(db, restaurantId).length;
  if (plan && count >= plan.tables) throw new UserError(`Your ${plan.name} plan includes up to ${plan.tables} tables. Upgrade to add more.`);
  db.prepare('INSERT INTO tables(restaurant_id,name,capacity) VALUES(?,?,?)').run(restaurantId, name, capacity);
  log(db, restaurantId, actor, 'table.added', `${name} · ${capacity} seats`);
}

/** Archives a table so past bookings keep their history. Refused while it holds upcoming bookings. */
export function removeTable(db: DatabaseSync, restaurantId: number, tableId: number, actor: string) {
  const table = db.prepare('SELECT name FROM tables WHERE id=? AND restaurant_id=? AND archived=0').get(tableId, restaurantId) as { name: string } | undefined;
  if (!table) throw new UserError('Table not found.');
  const upcoming = db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE table_id=? AND status IN ('confirmed','seated') AND date>=?").get(tableId, today()) as { n: number };
  if (upcoming.n) throw new UserError(`${table.name} has ${upcoming.n} upcoming booking(s). Move them to another table first.`);
  db.prepare('UPDATE tables SET archived=1 WHERE id=?').run(tableId);
  log(db, restaurantId, actor, 'table.removed', table.name);
}

// ---------- subscriptions ----------
export function choosePlan(db: DatabaseSync, restaurantId: number, planId: string, actor: string) {
  const plan = planById(planId);
  if (!plan) throw new UserError('Choose a plan.');
  const count = activeTables(db, restaurantId).length;
  if (count > plan.tables) throw new UserError(`The ${plan.name} plan includes up to ${plan.tables} tables; you have ${count}. Choose a larger plan or remove tables.`);
  const existing = getSubscription(db, restaurantId);
  if (existing) db.prepare('UPDATE subscriptions SET plan=?,updated_at=? WHERE restaurant_id=?').run(plan.id, Date.now(), restaurantId);
  else db.prepare("INSERT INTO subscriptions(restaurant_id,plan,status,updated_at) VALUES(?,?,'inactive',?)").run(restaurantId, plan.id, Date.now());
  if (existing?.plan !== plan.id) log(db, restaurantId, actor, existing ? 'subscription.plan_changed' : 'subscription.plan_chosen', plan.name);
}

export function setSubscriptionStatus(db: DatabaseSync, restaurantId: number, status: SubscriptionStatus, actor: string) {
  const sub = getSubscription(db, restaurantId);
  if (!sub) throw new UserError('Choose a plan first.');
  if (!['inactive', 'active', 'past_due', 'cancelled'].includes(status)) throw new UserError('Unknown subscription status.');
  const now = Date.now();
  if (status === 'active' && sub.status !== 'active') {
    db.prepare("UPDATE subscriptions SET status='active',started_at=?,renews_at=?,updated_at=? WHERE restaurant_id=?").run(now, now + 30 * DAY, now, restaurantId);
  } else {
    db.prepare('UPDATE subscriptions SET status=?,updated_at=? WHERE restaurant_id=?').run(status, now, restaurantId);
  }
  if (sub.status !== status) log(db, restaurantId, actor, `subscription.${status}`, planById(sub.plan)?.name || sub.plan);
}
