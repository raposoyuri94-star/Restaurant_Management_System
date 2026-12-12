import type { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { UserError, hash, log, ONBOARDING_STEPS, type Hours, type OnboardingStep, type SubscriptionStatus, type Table } from './db.ts';
import { validTime, toMinutes, today, getSubscription, type Rules } from './booking.ts';
import { planById } from './plans.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = 86_400_000;

export function validateCredentials(email: string, password: string) {
  if (!EMAIL.test(email) || email.length > 254 || password.length < 10 || password.length > 128) {
    throw new UserError('Use um email válido e uma palavra-passe com 10 a 128 caracteres.');
  }
}

/** Creates the owner account with default dinner hours and six starter tables. Returns the restaurant id. */
export function createRestaurant(db: DatabaseSync, input: { name: string; email: string; password: string }) {
  const name = input.name.trim();
  if (!name || name.length > 100) throw new UserError('Introduza o nome do restaurante (até 100 caracteres).');
  validateCredentials(input.email, input.password);
  const slug = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'restaurant') + '-' + randomBytes(3).toString('hex');
  db.exec('BEGIN IMMEDIATE');
  try {
    let id: number;
    try {
      id = Number(db.prepare("INSERT INTO restaurants(name,slug,email,password,onboarding,created_at) VALUES(?,?,?,?,'profile',?)").run(name, slug, input.email, hash(input.password), Date.now()).lastInsertRowid);
    } catch {
      throw new UserError('Não foi possível criar a conta. Tente outro email.');
    }
    const hours = db.prepare('INSERT INTO opening_hours(restaurant_id,weekday,open,close) VALUES(?,?,?,?)');
    for (let weekday = 0; weekday < 7; weekday++) hours.run(id, weekday, '17:00', '22:30');
    const table = db.prepare('INSERT INTO tables(restaurant_id,name,capacity) VALUES(?,?,?)');
    [2, 2, 4, 4, 6, 6].forEach((capacity, i) => table.run(id, `Mesa ${i + 1}`, capacity));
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
  if (!name || name.length > 100) throw new UserError('Introduza o nome do restaurante (até 100 caracteres).');
  if (phone.length > 30 || !/^[+\d\s().-]*$/.test(phone)) throw new UserError('Introduza um número de telefone válido.');
  if (address.length > 200) throw new UserError('O endereço deve ter no máximo 200 caracteres.');
  if (website) {
    if (!/^https?:\/\//i.test(website)) website = 'https://' + website;
    try { const url = new URL(website); if (!url.hostname.includes('.')) throw new Error(); website = url.toString(); }
    catch { throw new UserError('Introduza um endereço de site válido, por exemplo https://seurestaurante.co.mz'); }
    if (website.length > 200) throw new UserError('O endereço do site é demasiado longo.');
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
      throw new UserError('A hora de fecho deve ser posterior à hora de abertura, no mesmo dia.');
    }
    if (toMinutes(h.close) - toMinutes(h.open) < rules.seating_minutes) {
      throw new UserError('O horário de funcionamento deve permitir pelo menos uma permanência completa.');
    }
  }
  const within = (v: number, { min, max }: { min: number; max: number }) => Number.isInteger(v) && v >= min && v <= max;
  if (!(RULE_LIMITS.slot_interval as readonly number[]).includes(rules.slot_interval)
    || !within(rules.seating_minutes, RULE_LIMITS.seating_minutes) || rules.seating_minutes % 15
    || !within(rules.max_party, RULE_LIMITS.max_party)
    || !within(rules.max_days_ahead, RULE_LIMITS.max_days_ahead)
    || !within(rules.min_notice_minutes, RULE_LIMITS.min_notice_minutes)) {
    throw new UserError('Verifique as regras: permanência de 30 a 300 minutos (intervalos de 15 minutos), grupos de 1 a 30 pessoas e até 365 dias de antecedência.');
  }
  if (!activeTables(db, restaurantId).length) throw new UserError('Adicione pelo menos uma mesa antes de continuar.');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM opening_hours WHERE restaurant_id=?').run(restaurantId);
    const insert = db.prepare('INSERT INTO opening_hours(restaurant_id,weekday,open,close) VALUES(?,?,?,?)');
    for (const h of hours) insert.run(restaurantId, h.weekday, h.open, h.close);
    db.prepare('UPDATE restaurants SET slot_interval=?,seating_minutes=?,max_party=?,max_days_ahead=?,min_notice_minutes=? WHERE id=?')
      .run(rules.slot_interval, rules.seating_minutes, rules.max_party, rules.max_days_ahead, rules.min_notice_minutes, restaurantId);
    log(db, restaurantId, actor, 'restaurant.setup_updated', `${hours.length} dias de funcionamento · ${rules.seating_minutes}-min de permanência`);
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
  if (!name || name.length > 40 || !Number.isInteger(capacity) || capacity < 1 || capacity > 30) throw new UserError('Dê um nome à mesa (até 40 caracteres) e indique entre 1 e 30 lugares.');
  const plan = planById(getSubscription(db, restaurantId)?.plan);
  const count = activeTables(db, restaurantId).length;
  if (plan && count >= plan.tables) throw new UserError(`O seu plano ${plan.name} inclui até ${plan.tables} mesas. Mude de plano para adicionar mais.`);
  db.prepare('INSERT INTO tables(restaurant_id,name,capacity) VALUES(?,?,?)').run(restaurantId, name, capacity);
  log(db, restaurantId, actor, 'table.added', `${name} · ${capacity} lugares`);
}

/** Archives a table so past bookings keep their history. Refused while it holds upcoming bookings. */
export function removeTable(db: DatabaseSync, restaurantId: number, tableId: number, actor: string) {
  const table = db.prepare('SELECT name FROM tables WHERE id=? AND restaurant_id=? AND archived=0').get(tableId, restaurantId) as { name: string } | undefined;
  if (!table) throw new UserError('Mesa não encontrada.');
  const upcoming = db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE table_id=? AND status IN ('confirmed','seated') AND date>=?").get(tableId, today()) as { n: number };
  if (upcoming.n) throw new UserError(`${table.name} tem ${upcoming.n} reservas futuras. Mova-as primeiro para outra mesa.`);
  db.prepare('UPDATE tables SET archived=1 WHERE id=?').run(tableId);
  log(db, restaurantId, actor, 'table.removed', table.name);
}

// ---------- subscriptions ----------
export function choosePlan(db: DatabaseSync, restaurantId: number, planId: string, actor: string) {
  const plan = planById(planId);
  if (!plan) throw new UserError('Escolha um plano.');
  const count = activeTables(db, restaurantId).length;
  if (count > plan.tables) throw new UserError(`O plano ${plan.name} inclui até ${plan.tables} mesas; tem ${count}. Escolha um plano maior ou remova mesas.`);
  const existing = getSubscription(db, restaurantId);
  if (existing) db.prepare('UPDATE subscriptions SET plan=?,updated_at=? WHERE restaurant_id=?').run(plan.id, Date.now(), restaurantId);
  else db.prepare("INSERT INTO subscriptions(restaurant_id,plan,status,updated_at) VALUES(?,?,'inactive',?)").run(restaurantId, plan.id, Date.now());
  if (existing?.plan !== plan.id) log(db, restaurantId, actor, existing ? 'subscription.plan_changed' : 'subscription.plan_chosen', plan.name);
}

export function setSubscriptionStatus(db: DatabaseSync, restaurantId: number, status: SubscriptionStatus, actor: string) {
  const sub = getSubscription(db, restaurantId);
  if (!sub) throw new UserError('Escolha primeiro um plano.');
  if (!['inactive', 'active', 'past_due', 'cancelled'].includes(status)) throw new UserError('Estado de subscrição desconhecido.');
  const now = Date.now();
  if (status === 'active' && sub.status !== 'active') {
    db.prepare("UPDATE subscriptions SET status='active',started_at=?,renews_at=?,updated_at=? WHERE restaurant_id=?").run(now, now + 30 * DAY, now, restaurantId);
  } else {
    db.prepare('UPDATE subscriptions SET status=?,updated_at=? WHERE restaurant_id=?').run(status, now, restaurantId);
  }
  if (sub.status !== status) log(db, restaurantId, actor, `subscription.${status}`, planById(sub.plan)?.name || sub.plan);
}
