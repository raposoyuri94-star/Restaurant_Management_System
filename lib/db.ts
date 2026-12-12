import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import path from 'node:path';

/** Base tables (the original schema). New columns are added by `addColumns`, so old databases upgrade in place. */
const schema = `
  CREATE TABLE IF NOT EXISTS restaurants(id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, restaurant_id INTEGER REFERENCES restaurants(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS tables(id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id), name TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity>0));
  CREATE TABLE IF NOT EXISTS reservations(id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id), table_id INTEGER NOT NULL REFERENCES tables(id), name TEXT NOT NULL, email TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, guests INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed');
  CREATE TABLE IF NOT EXISTS opening_hours(restaurant_id INTEGER NOT NULL REFERENCES restaurants(id), weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6), open TEXT NOT NULL, close TEXT NOT NULL, PRIMARY KEY(restaurant_id, weekday));
  CREATE TABLE IF NOT EXISTS subscriptions(restaurant_id INTEGER PRIMARY KEY REFERENCES restaurants(id), plan TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'inactive', started_at INTEGER, renews_at INTEGER, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id), reservation_id INTEGER REFERENCES reservations(id), channel TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY, restaurant_id INTEGER REFERENCES restaurants(id), actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS table_blocks(id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id), table_id INTEGER NOT NULL REFERENCES tables(id), date TEXT NOT NULL, start_min INTEGER NOT NULL, end_min INTEGER NOT NULL CHECK(end_min > start_min), reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS admins(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS admin_sessions(token TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
`;

function addColumns(db: DatabaseSync, table: string, columns: Record<string, string>) {
  const existing = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name));
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}

export function connect(filename?: string) {
  const file = filename || process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'gather.sqlite');
  if (file !== ':memory:') mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  db.exec(schema);
  addColumns(db, 'restaurants', {
    phone: "TEXT NOT NULL DEFAULT ''",
    address: "TEXT NOT NULL DEFAULT ''",
    website: "TEXT NOT NULL DEFAULT ''",
    status: "TEXT NOT NULL DEFAULT 'active'",
    onboarding: "TEXT NOT NULL DEFAULT 'profile'",
    slot_interval: 'INTEGER NOT NULL DEFAULT 30',
    seating_minutes: 'INTEGER NOT NULL DEFAULT 90',
    max_party: 'INTEGER NOT NULL DEFAULT 8',
    max_days_ahead: 'INTEGER NOT NULL DEFAULT 60',
    min_notice_minutes: 'INTEGER NOT NULL DEFAULT 60',
    created_at: 'INTEGER NOT NULL DEFAULT 0',
    brand_color: "TEXT NOT NULL DEFAULT '#3358ff'",
    button_label: "TEXT NOT NULL DEFAULT 'Reservar mesa'",
    brand_font: "TEXT NOT NULL DEFAULT 'modern'",
    brand_corners: "TEXT NOT NULL DEFAULT 'rounded'",
    brand_background: "TEXT NOT NULL DEFAULT 'light'",
  });
  addColumns(db, 'tables', { archived: 'INTEGER NOT NULL DEFAULT 0', online: 'INTEGER NOT NULL DEFAULT 1' });
  addColumns(db, 'reservations', {
    phone: "TEXT NOT NULL DEFAULT ''",
    notes: "TEXT NOT NULL DEFAULT ''",
    duration: 'INTEGER NOT NULL DEFAULT 90',
    code: 'TEXT',
    created_at: 'INTEGER NOT NULL DEFAULT 0',
  });
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS reservations_code ON reservations(code);
    CREATE INDEX IF NOT EXISTS reservations_day ON reservations(restaurant_id, date);
    CREATE INDEX IF NOT EXISTS activity_recent ON activity(created_at);
    CREATE INDEX IF NOT EXISTS table_blocks_day ON table_blocks(table_id, date);
  `);
  return db;
}

let instance: DatabaseSync;
export function database() { return instance ||= connect(); }

export function hash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
export function verify(password: string, stored: string) {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(key, 'hex'));
}

import { UserError } from './errors.ts';
export { UserError };
export const message = (e: unknown, fallback: string) => e instanceof UserError ? e.message : fallback;

export const ONBOARDING_STEPS = ['profile', 'setup', 'plan', 'activate', 'done'] as const;
export type OnboardingStep = typeof ONBOARDING_STEPS[number];

export type Restaurant = {
  id: number; name: string; slug: string; email: string; password: string;
  phone: string; address: string; website: string;
  status: 'active' | 'suspended'; onboarding: OnboardingStep;
  slot_interval: number; seating_minutes: number; max_party: number; max_days_ahead: number; min_notice_minutes: number;
  created_at: number;
  brand_color: string; button_label: string; brand_font: string; brand_corners: string; brand_background: string;
};
export type PublicRestaurant = Omit<Restaurant, 'password'>;
/** `online`: 1 when online bookings may use the table; staff can always seat guests at it. */
export type Table = { id: number; name: string; capacity: number; online: number };
export type TableBlock = { id: number; table_id: number; start_min: number; end_min: number; reason: string };
export type Hours = { weekday: number; open: string; close: string };
export type Subscription = { restaurant_id: number; plan: string; status: SubscriptionStatus; started_at: number | null; renews_at: number | null; updated_at: number };
export type SubscriptionStatus = 'inactive' | 'active' | 'past_due' | 'cancelled';
export type ReservationStatus = 'confirmed' | 'seated' | 'completed' | 'cancelled' | 'no_show';
export type Reservation = {
  id: number; name: string; email: string; phone: string; notes: string; date: string; time: string;
  guests: number; duration: number; status: ReservationStatus; table_name: string; table_id: number; code: string | null;
};

export const RESTAURANT_COLUMNS = 'id,name,slug,email,phone,address,website,status,onboarding,slot_interval,seating_minutes,max_party,max_days_ahead,min_notice_minutes,created_at,brand_color,button_label,brand_font,brand_corners,brand_background';

export function log(db: DatabaseSync, restaurantId: number | null, actor: string, action: string, detail = '') {
  db.prepare('INSERT INTO activity(restaurant_id,actor,action,detail,created_at) VALUES(?,?,?,?,?)').run(restaurantId, actor, action, detail, Date.now());
}
