import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
export { Database, connect, database } from './postgres.ts';
import type { Database } from './postgres.ts';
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
export const message = (e: unknown, fallback: string) => (e instanceof UserError ? e.message : fallback);

export const ONBOARDING_STEPS = ['profile', 'setup', 'plan', 'activate', 'done'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export type Restaurant = {
  id: number;
  name: string;
  slug: string;
  email: string;
  password: string;
  phone: string;
  address: string;
  website: string;
  status: 'active' | 'suspended';
  onboarding: OnboardingStep;
  slot_interval: number;
  seating_minutes: number;
  max_party: number;
  max_days_ahead: number;
  min_notice_minutes: number;
  created_at: number;
  brand_color: string;
  button_label: string;
  brand_font: string;
  brand_corners: string;
  brand_background: string;
};
export type PublicRestaurant = Omit<Restaurant, 'password'>;
/** `online`: 1 when online bookings may use the table; staff can always seat guests at it. */
export type Table = { id: number; name: string; capacity: number; online: number };
export type TableBlock = { id: number; table_id: number; start_min: number; end_min: number; reason: string };
export type Hours = { weekday: number; open: string; close: string };
export type Subscription = {
  restaurant_id: number;
  plan: string;
  status: SubscriptionStatus;
  started_at: number | null;
  renews_at: number | null;
  updated_at: number;
};
export type SubscriptionStatus = 'inactive' | 'active' | 'past_due' | 'cancelled';
export type ReservationStatus = 'confirmed' | 'seated' | 'completed' | 'cancelled' | 'no_show';
export type Reservation = {
  id: number;
  name: string;
  email: string;
  phone: string;
  notes: string;
  date: string;
  time: string;
  guests: number;
  duration: number;
  status: ReservationStatus;
  table_name: string;
  table_id: number;
  code: string | null;
};

export const RESTAURANT_COLUMNS =
  'id,name,slug,email,phone,address,website,status,onboarding,slot_interval,seating_minutes,max_party,max_days_ahead,min_notice_minutes,created_at,brand_color,button_label,brand_font,brand_corners,brand_background';

export async function log(db: Database, restaurantId: number | null, actor: string, action: string, detail = '') {
  await db
    .prepare('INSERT INTO activity(restaurant_id,actor,action,detail,created_at) VALUES(?,?,?,?,?)')
    .run(restaurantId, actor, action, detail, Date.now());
}
