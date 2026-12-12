import type { Database } from './db.ts';
import { randomBytes } from 'node:crypto';
import {
  UserError,
  hash,
  log,
  ONBOARDING_STEPS,
  type Hours,
  type OnboardingStep,
  type SubscriptionStatus,
  type Table,
  type TableBlock,
} from './db.ts';
import { validTime, validDate, fromMinutes, toMinutes, today, getSubscription, type Rules } from './booking.ts';
import { planById } from './plans.ts';
import { parseBrand, type Brand } from './brand.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = 86_400_000;

export function validateCredentials(email: string, password: string) {
  if (!EMAIL.test(email) || email.length > 254 || password.length < 10 || password.length > 128) {
    throw new UserError('Use um email válido e uma palavra-passe com 10 a 128 caracteres.');
  }
}

/** Creates the owner account with default dinner hours and six starter tables. Returns the restaurant id. */
export async function createRestaurant(db: Database, input: { name: string; email: string; password: string }) {
  const name = input.name.trim();
  if (!name || name.length > 100) throw new UserError('Introduza o nome do restaurante (até 100 caracteres).');
  validateCredentials(input.email, input.password);
  const slug =
    (name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'restaurant') +
    '-' +
    randomBytes(3).toString('hex');
  return db.transaction(async (db) => {
    let id: number;
    try {
      id = Number(
        (
          await db
            .prepare("INSERT INTO restaurants(name,slug,email,password,onboarding,created_at) VALUES(?,?,?,?,'profile',?)")
            .run(name, slug, input.email, hash(input.password), Date.now())
        ).lastInsertRowid,
      );
    } catch {
      throw new UserError('Não foi possível criar a conta. Tente outro email.');
    }
    const hours = db.prepare('INSERT INTO opening_hours(restaurant_id,weekday,open,close) VALUES(?,?,?,?)');
    for (let weekday = 0; weekday < 7; weekday++) await hours.run(id, weekday, '17:00', '22:30');
    const table = db.prepare('INSERT INTO tables(restaurant_id,name,capacity) VALUES(?,?,?)');
    for (const [i, capacity] of [2, 2, 4, 4, 6, 6].entries()) await table.run(id, `Mesa ${i + 1}`, capacity);
    await log(db, id, input.email, 'restaurant.signed_up', name);
    return id;
  }, undefined);
}

/** Moves onboarding forward to `to`, never backwards. */
export async function advanceOnboarding(db: Database, restaurantId: number, current: OnboardingStep, to: OnboardingStep) {
  return db.transaction(async (db) => {
    if (ONBOARDING_STEPS.indexOf(to) > ONBOARDING_STEPS.indexOf(current)) {
      await db.prepare('UPDATE restaurants SET onboarding=? WHERE id=?').run(to, restaurantId);
    }
  }, restaurantId);
}

export async function saveProfile(
  db: Database,
  restaurantId: number,
  input: { name: string; phone: string; address: string; website: string },
  actor: string,
) {
  return db.transaction(async (db) => {
    const name = input.name.trim(),
      phone = input.phone.trim(),
      address = input.address.trim();
    let website = input.website.trim();
    if (!name || name.length > 100) throw new UserError('Introduza o nome do restaurante (até 100 caracteres).');
    if (phone.length > 30 || !/^[+\d\s().-]*$/.test(phone)) throw new UserError('Introduza um número de telefone válido.');
    if (address.length > 200) throw new UserError('O endereço deve ter no máximo 200 caracteres.');
    if (website) {
      if (!/^https?:\/\//i.test(website)) website = 'https://' + website;
      try {
        const url = new URL(website);
        if (!url.hostname.includes('.')) throw new Error();
        website = url.toString();
      } catch {
        throw new UserError('Introduza um endereço de site válido, por exemplo https://seurestaurante.co.mz');
      }
      if (website.length > 200) throw new UserError('O endereço do site é demasiado longo.');
    }
    await db
      .prepare('UPDATE restaurants SET name=?,phone=?,address=?,website=? WHERE id=?')
      .run(name, phone, address, website, restaurantId);
    await log(db, restaurantId, actor, 'restaurant.profile_updated', name);
  }, restaurantId);
}

export const RULE_LIMITS = {
  slot_interval: [15, 30, 60],
  seating_minutes: { min: 30, max: 300 },
  max_party: { min: 1, max: 30 },
  max_days_ahead: { min: 1, max: 365 },
  min_notice_minutes: { min: 0, max: 2880 },
} as const;

/** Replaces opening hours (missing weekday = closed) and booking rules. */
export async function saveSetup(db: Database, restaurantId: number, hours: Hours[], rules: Rules, actor: string) {
  for (const h of hours) {
    if (!validTime(h.open) || !validTime(h.close) || toMinutes(h.close) <= toMinutes(h.open)) {
      throw new UserError('A hora de fecho deve ser posterior à hora de abertura, no mesmo dia.');
    }
    if (toMinutes(h.close) - toMinutes(h.open) < rules.seating_minutes) {
      throw new UserError('O horário de funcionamento deve permitir pelo menos uma permanência completa.');
    }
  }
  const within = (v: number, { min, max }: { min: number; max: number }) => Number.isInteger(v) && v >= min && v <= max;
  if (
    !(RULE_LIMITS.slot_interval as readonly number[]).includes(rules.slot_interval) ||
    !within(rules.seating_minutes, RULE_LIMITS.seating_minutes) ||
    rules.seating_minutes % 15 ||
    !within(rules.max_party, RULE_LIMITS.max_party) ||
    !within(rules.max_days_ahead, RULE_LIMITS.max_days_ahead) ||
    !within(rules.min_notice_minutes, RULE_LIMITS.min_notice_minutes)
  ) {
    throw new UserError(
      'Verifique as regras: permanência de 30 a 300 minutos (intervalos de 15 minutos), grupos de 1 a 30 pessoas e até 365 dias de antecedência.',
    );
  }
  if (!(await activeTables(db, restaurantId)).length) throw new UserError('Adicione pelo menos uma mesa antes de continuar.');
  return db.transaction(async (db) => {
    await db.prepare('DELETE FROM opening_hours WHERE restaurant_id=?').run(restaurantId);
    const insert = db.prepare('INSERT INTO opening_hours(restaurant_id,weekday,open,close) VALUES(?,?,?,?)');
    for (const h of hours) await insert.run(restaurantId, h.weekday, h.open, h.close);
    await db
      .prepare('UPDATE restaurants SET slot_interval=?,seating_minutes=?,max_party=?,max_days_ahead=?,min_notice_minutes=? WHERE id=?')
      .run(rules.slot_interval, rules.seating_minutes, rules.max_party, rules.max_days_ahead, rules.min_notice_minutes, restaurantId);
    await log(
      db,
      restaurantId,
      actor,
      'restaurant.setup_updated',
      `${hours.length} dias de funcionamento · ${rules.seating_minutes}-min de permanência`,
    );
  }, restaurantId);
}

export const activeTables = async (db: Database, restaurantId: number) =>
  (await db
    .prepare('SELECT id,name,capacity,online FROM tables WHERE restaurant_id=? AND archived=0 ORDER BY id')
    .all(restaurantId)) as Table[];

export async function addTable(db: Database, restaurantId: number, name: string, capacity: number, actor: string) {
  return db.transaction(async (db) => {
    name = name.trim();
    if (!name || name.length > 40 || !Number.isInteger(capacity) || capacity < 1 || capacity > 30)
      throw new UserError('Dê um nome à mesa (até 40 caracteres) e indique entre 1 e 30 lugares.');
    const plan = planById((await getSubscription(db, restaurantId))?.plan);
    const count = (await activeTables(db, restaurantId)).length;
    if (plan && count >= plan.tables)
      throw new UserError(`O seu plano ${plan.name} inclui até ${plan.tables} mesas. Mude de plano para adicionar mais.`);
    await db.prepare('INSERT INTO tables(restaurant_id,name,capacity) VALUES(?,?,?)').run(restaurantId, name, capacity);
    await log(db, restaurantId, actor, 'table.added', `${name} · ${capacity} lugares`);
  }, restaurantId);
}

/** Archives a table so past bookings keep their history. Refused while it holds upcoming bookings. */
export async function removeTable(db: Database, restaurantId: number, tableId: number, actor: string) {
  return db.transaction(async (db) => {
    const table = (await db.prepare('SELECT name FROM tables WHERE id=? AND restaurant_id=? AND archived=0').get(tableId, restaurantId)) as
      { name: string } | undefined;
    if (!table) throw new UserError('Mesa não encontrada.');
    const upcoming = (await db
      .prepare("SELECT COUNT(*) AS n FROM reservations WHERE table_id=? AND status IN ('confirmed','seated') AND date>=?")
      .get(tableId, today())) as { n: number };
    if (upcoming.n) throw new UserError(`${table.name} tem ${upcoming.n} reservas futuras. Mova-as primeiro para outra mesa.`);
    await db.prepare('UPDATE tables SET archived=1 WHERE id=?').run(tableId);
    await log(db, restaurantId, actor, 'table.removed', table.name);
  }, restaurantId);
}

// ---------- booking brand ----------
/** Saves the booking button and booking-page look. Returns the cleaned values. */
export async function saveBrand(db: Database, restaurantId: number, input: Partial<Record<keyof Brand, string>>, actor: string) {
  return db.transaction(async (db) => {
    const b = parseBrand(input);
    await db
      .prepare('UPDATE restaurants SET brand_color=?,button_label=?,brand_font=?,brand_corners=?,brand_background=? WHERE id=?')
      .run(b.color, b.label, b.font, b.corners, b.background, restaurantId);
    await log(db, restaurantId, actor, 'restaurant.brand_updated', `${b.label} · ${b.color}`);
    return b;
  }, restaurantId);
}

// ---------- table availability ----------
const ownTable = async (db: Database, restaurantId: number, tableId: number) =>
  (await db.prepare('SELECT id,name FROM tables WHERE id=? AND restaurant_id=? AND archived=0').get(tableId, restaurantId)) as
    { id: number; name: string } | undefined;

/** Takes a table in or out of online booking. Staff can still seat guests at an offline table. */
export async function setTableOnline(db: Database, restaurantId: number, tableId: number, online: boolean, actor: string) {
  return db.transaction(async (db) => {
    const table = await ownTable(db, restaurantId, tableId);
    if (!table) throw new UserError('Mesa não encontrada.');
    if ((await db.prepare('UPDATE tables SET online=? WHERE id=? AND online<>?').run(online ? 1 : 0, table.id, online ? 1 : 0)).changes) {
      await log(db, restaurantId, actor, online ? 'table.online' : 'table.offline', table.name);
    }
  }, restaurantId);
}

export const formatBlock = (b: Pick<TableBlock, 'start_min' | 'end_min'>) =>
  b.start_min === 0 && b.end_min === 1440 ? 'todo o dia' : `${fromMinutes(b.start_min)}–${fromMinutes(b.end_min)}`;

/** Makes a table unavailable on `date` for [from, to), or all day. Refused while a live booking overlaps. */
export async function blockTable(
  db: Database,
  restaurantId: number,
  input: { tableId: number; date: string; from: string; to: string; allDay: boolean; reason: string },
  actor: string,
) {
  return db.transaction(async (db) => {
    const table = await ownTable(db, restaurantId, input.tableId);
    if (!table) throw new UserError('Mesa não encontrada.');
    if (!validDate(input.date)) throw new UserError('Escolha uma data válida.');
    if (input.date < today()) throw new UserError('Não é possível bloquear mesas em dias que já passaram.');
    const reason = input.reason.trim();
    if (reason.length > 80) throw new UserError('Use um motivo com até 80 caracteres.');
    let start = 0,
      end = 1440;
    if (!input.allDay) {
      if (!validTime(input.from) || !validTime(input.to) || toMinutes(input.to) <= toMinutes(input.from)) {
        throw new UserError('Indique uma hora de fim posterior à hora de início.');
      }
      start = toMinutes(input.from);
      end = toMinutes(input.to);
    }
    const clash = (await db
      .prepare(
        `SELECT name,time FROM reservations r WHERE r.table_id=? AND r.date=? AND r.status IN ('confirmed','seated')
    AND (CAST(substr(r.time,1,2) AS INTEGER)*60+CAST(substr(r.time,4,2) AS INTEGER)) < ?
    AND ? < (CAST(substr(r.time,1,2) AS INTEGER)*60+CAST(substr(r.time,4,2) AS INTEGER)) + r.duration ORDER BY r.time LIMIT 1`,
      )
      .get(table.id, input.date, end, start)) as { name: string; time: string } | undefined;
    if (clash)
      throw new UserError(
        `${table.name} tem uma reserva nesse período (${clash.name}, às ${clash.time}). Mova-a primeiro para outra mesa.`,
      );
    await db
      .prepare('INSERT INTO table_blocks(restaurant_id,table_id,date,start_min,end_min,reason,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(restaurantId, table.id, input.date, start, end, reason, Date.now());
    await log(
      db,
      restaurantId,
      actor,
      'table.blocked',
      `${table.name} · ${input.date} ${formatBlock({ start_min: start, end_min: end })}${reason ? ` · ${reason}` : ''}`,
    );
  }, restaurantId);
}

export async function unblockTable(db: Database, restaurantId: number, blockId: number, actor: string) {
  return db.transaction(async (db) => {
    const block = (await db
      .prepare(
        'SELECT b.id,b.date,b.start_min,b.end_min,t.name FROM table_blocks b JOIN tables t ON t.id=b.table_id WHERE b.id=? AND b.restaurant_id=?',
      )
      .get(blockId, restaurantId)) as { id: number; date: string; start_min: number; end_min: number; name: string } | undefined;
    if (!block) throw new UserError('Bloqueio não encontrado.');
    await db.prepare('DELETE FROM table_blocks WHERE id=?').run(block.id);
    await log(db, restaurantId, actor, 'table.unblocked', `${block.name} · ${block.date} ${formatBlock(block)}`);
  }, restaurantId);
}

export const blocksOn = async (db: Database, restaurantId: number, date: string) =>
  (await db
    .prepare('SELECT id,table_id,start_min,end_min,reason FROM table_blocks WHERE restaurant_id=? AND date=? ORDER BY start_min')
    .all(restaurantId, date)) as TableBlock[];

// ---------- subscriptions ----------
export async function choosePlan(db: Database, restaurantId: number, planId: string, actor: string) {
  return db.transaction(async (db) => {
    const plan = planById(planId);
    if (!plan) throw new UserError('Escolha um plano.');
    const count = (await activeTables(db, restaurantId)).length;
    if (count > plan.tables)
      throw new UserError(`O plano ${plan.name} inclui até ${plan.tables} mesas; tem ${count}. Escolha um plano maior ou remova mesas.`);
    const existing = await getSubscription(db, restaurantId);
    if (existing)
      await db.prepare('UPDATE subscriptions SET plan=?,updated_at=? WHERE restaurant_id=?').run(plan.id, Date.now(), restaurantId);
    else
      await db
        .prepare("INSERT INTO subscriptions(restaurant_id,plan,status,updated_at) VALUES(?,?,'inactive',?)")
        .run(restaurantId, plan.id, Date.now());
    if (existing?.plan !== plan.id)
      await log(db, restaurantId, actor, existing ? 'subscription.plan_changed' : 'subscription.plan_chosen', plan.name);
  }, restaurantId);
}

export async function setSubscriptionStatus(db: Database, restaurantId: number, status: SubscriptionStatus, actor: string) {
  return db.transaction(async (db) => {
    const sub = await getSubscription(db, restaurantId);
    if (!sub) throw new UserError('Escolha primeiro um plano.');
    if (!['inactive', 'active', 'past_due', 'cancelled'].includes(status)) throw new UserError('Estado de subscrição desconhecido.');
    const now = Date.now();
    if (status === 'active' && sub.status === 'cancelled' && (sub.renews_at ?? 0) > now) {
      // Resuming within the period already paid for keeps the same renewal date.
      await db.prepare("UPDATE subscriptions SET status='active',updated_at=? WHERE restaurant_id=?").run(now, restaurantId);
    } else if (status === 'active' && sub.status !== 'active') {
      await db
        .prepare("UPDATE subscriptions SET status='active',started_at=?,renews_at=?,updated_at=? WHERE restaurant_id=?")
        .run(now, now + 30 * DAY, now, restaurantId);
    } else {
      await db.prepare('UPDATE subscriptions SET status=?,updated_at=? WHERE restaurant_id=?').run(status, now, restaurantId);
    }
    if (sub.status !== status) await log(db, restaurantId, actor, `subscription.${status}`, planById(sub.plan)?.name || sub.plan);
  }, restaurantId);
}

/** The owner's first activation: one free month, then the platform admin records each payment. */
export async function startFirstPeriod(db: Database, restaurantId: number, actor: string) {
  return db.transaction(async (db) => {
    const sub = await getSubscription(db, restaurantId);
    if (!sub) throw new UserError('Escolha primeiro um plano.');
    if (sub.status === 'active') return;
    if (sub.status !== 'inactive' || sub.started_at)
      throw new UserError('A sua subscrição precisa de ser renovada. Contacte a Nexzo agency para a reactivar.');
    await setSubscriptionStatus(db, restaurantId, 'active', actor);
  }, restaurantId);
}

/** Owners may cancel, and may undo a cancellation while the current period lasts. */
export async function ownerSetSubscription(db: Database, restaurantId: number, status: string, actor: string) {
  return db.transaction(async (db) => {
    const sub = await getSubscription(db, restaurantId);
    if (!sub) throw new UserError('Escolha primeiro um plano.');
    if (status === 'cancelled') {
      if (sub.status !== 'active') throw new UserError('Só é possível cancelar uma subscrição activa.');
    } else if (status === 'active') {
      if (sub.status !== 'cancelled' || (sub.renews_at ?? 0) <= Date.now())
        throw new UserError('O período pago terminou. Contacte a Nexzo agency para reactivar a subscrição.');
    } else throw new UserError('Estado de subscrição desconhecido.');
    await setSubscriptionStatus(db, restaurantId, status, actor);
  }, restaurantId);
}

/** The platform admin records a month's payment: 30 more days from the current renewal date (or today, if it has passed). */
export async function recordPayment(db: Database, restaurantId: number, actor: string, now = Date.now()) {
  return db.transaction(async (db) => {
    const sub = await getSubscription(db, restaurantId, now);
    if (!sub) throw new UserError('Este restaurante ainda não escolheu um plano.');
    const from = sub.status === 'active' || sub.status === 'cancelled' ? Math.max(sub.renews_at ?? now, now) : now;
    const renews = from + 30 * DAY;
    await db
      .prepare("UPDATE subscriptions SET status='active',started_at=COALESCE(started_at,?),renews_at=?,updated_at=? WHERE restaurant_id=?")
      .run(now, renews, now, restaurantId);
    await log(db, restaurantId, actor, 'subscription.payment_recorded', `${planById(sub.plan)?.name || sub.plan} · até ${new Date(renews).toLocaleDateString('pt-MZ')}`);
  }, restaurantId);
}
