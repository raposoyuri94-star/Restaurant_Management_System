import type { Database } from './db.ts';
import { randomBytes } from 'node:crypto';
import { planById } from './plans.ts';
import { UserError, log, RESTAURANT_COLUMNS, type Hours, type PublicRestaurant, type ReservationStatus, type Subscription } from './db.ts';

// ---------- dates & times (server-local calendar) ----------
const pad = (n: number) => String(n).padStart(2, '0');
export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMinutes = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = (now = new Date()) => isoDate(now);
export const validTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
export function validDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00');
  return !Number.isNaN(d.getTime()) && isoDate(d) === s;
}
export function addDays(date: string, days: number) {
  const d = new Date(date + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return isoDate(d);
}
export const weekdayOf = (date: string) => new Date(date + 'T00:00:00').getDay();
export const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
export function formatDate(date: string) {
  return new Date(date + 'T00:00:00').toLocaleDateString('pt-MZ', { weekday: 'short', day: 'numeric', month: 'short' });
}

// ---------- lookups ----------
export type Rules = Pick<PublicRestaurant, 'slot_interval' | 'seating_minutes' | 'max_party' | 'max_days_ahead' | 'min_notice_minutes'>;

export async function getRestaurant(db: Database, by: 'id' | 'slug', value: number | string) {
  return (await db.prepare(`SELECT ${RESTAURANT_COLUMNS} FROM restaurants WHERE ${by === 'id' ? 'id' : 'slug'}=?`).get(value)) as
    PublicRestaurant | undefined;
}
export async function getHours(db: Database, restaurantId: number) {
  return (await db
    .prepare('SELECT weekday,open,close FROM opening_hours WHERE restaurant_id=? ORDER BY weekday')
    .all(restaurantId)) as Hours[];
}
/** Active subscriptions whose paid period has ended become past due (for one restaurant, or all of them).
 *  Online bookings stop until the platform admin records the next payment. */
export async function expireSubscriptions(db: Database, restaurantId?: number, now = Date.now()) {
  const expired = (await db
    .prepare(
      `UPDATE subscriptions SET status='past_due',updated_at=? WHERE status='active' AND renews_at IS NOT NULL AND renews_at<=?${restaurantId === undefined ? '' : ' AND restaurant_id=?'} RETURNING restaurant_id,plan`,
    )
    .all(...(restaurantId === undefined ? [now, now] : [now, now, restaurantId]))) as { restaurant_id: number; plan: string }[];
  for (const sub of expired) await log(db, sub.restaurant_id, 'system', 'subscription.past_due', planById(sub.plan)?.name || sub.plan);
}
export async function getSubscription(db: Database, restaurantId: number, now = Date.now()) {
  await expireSubscriptions(db, restaurantId, now);
  return (await db.prepare('SELECT * FROM subscriptions WHERE restaurant_id=?').get(restaurantId)) as Subscription | undefined;
}

/** A restaurant takes online bookings only when it is active, set up, and subscribed. */
export async function bookable(db: Database, restaurant: PublicRestaurant): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sub = await getSubscription(db, restaurant.id);
  if (restaurant.status !== 'active' || restaurant.onboarding !== 'done' || sub?.status !== 'active') {
    return { ok: false, reason: 'Este restaurante não está a aceitar reservas online de momento. Contacte-o directamente.' };
  }
  return { ok: true };
}

// ---------- slots ----------
/** Start times a guest may book on `date`, from opening hours and booking rules (ignores table availability). */
export function daySlots(rules: Rules, hours: Hours[], date: string, now = new Date()) {
  if (!validDate(date)) return [];
  const first = today(now);
  if (date < first || date > addDays(first, rules.max_days_ahead)) return [];
  const day = hours.find((h) => h.weekday === weekdayOf(date));
  if (!day) return [];
  const earliest = date === first ? now.getHours() * 60 + now.getMinutes() + rules.min_notice_minutes : -1;
  const slots: string[] = [];
  for (let m = toMinutes(day.open); m + rules.seating_minutes <= toMinutes(day.close); m += rules.slot_interval) {
    if (m >= earliest) slots.push(fromMinutes(m));
  }
  return slots;
}

/** Every start time the restaurant could offer on some day of the week, for the time picker. */
export function allTimes(rules: Rules, hours: Hours[]) {
  const set = new Set<string>();
  for (const day of hours) {
    for (let m = toMinutes(day.open); m + rules.seating_minutes <= toMinutes(day.close); m += rules.slot_interval) set.add(fromMinutes(m));
  }
  return [...set].sort();
}

const ACTIVE = "('confirmed','seated')";
const START = '(CAST(substr(r.time,1,2) AS INTEGER)*60+CAST(substr(r.time,4,2) AS INTEGER))';
/** True when a staff block overlaps [?, ?) on table t for date ?. Params: date, end, start. */
const BLOCKED = 'EXISTS(SELECT 1 FROM table_blocks b WHERE b.table_id=t.id AND b.date=? AND b.start_min < ? AND ? < b.end_min)';

/** Smallest free table that fits the party for [time, time+duration), or undefined.
 *  Skips tables taken out of online booking and tables blocked by staff for that period. */
export async function freeTable(
  db: Database,
  restaurantId: number,
  date: string,
  time: string,
  duration: number,
  guests: number,
  excludeReservation = 0,
) {
  const start = toMinutes(time);
  const row = (await db
    .prepare(
      `SELECT t.id FROM tables t WHERE t.restaurant_id=? AND t.archived=0 AND t.online=1 AND t.capacity>=?
    AND NOT ${BLOCKED}
    AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.table_id=t.id AND r.date=? AND r.id<>? AND r.status IN ${ACTIVE}
      AND ${START} < ? AND ? < ${START} + r.duration)
    ORDER BY t.capacity, t.id LIMIT 1`,
    )
    .get(restaurantId, guests, date, start + duration, start, date, excludeReservation, start + duration, start)) as
    { id: number } | undefined;
  return row?.id;
}

export type Slot = { date: string; time: string };
export type Availability = { available: true } | { available: false; reason: string; alternatives: Slot[] };

async function openSlots(db: Database, r: PublicRestaurant, hours: Hours[], date: string, guests: number, now: Date) {
  const available: string[] = [];
  for (const time of daySlots(r, hours, date, now)) {
    if (await freeTable(db, r.id, date, time, r.seating_minutes, guests)) available.push(time);
  }
  return available;
}
const nearest = (slots: string[], time: string, count: number) =>
  [...slots]
    .sort((a, b) => Math.abs(toMinutes(a) - toMinutes(time)) - Math.abs(toMinutes(b) - toMinutes(time)))
    .slice(0, count)
    .sort();

/** Finds the closest alternative times, on the same day first, then the next open days. */
export async function checkAvailability(
  db: Database,
  r: PublicRestaurant,
  hours: Hours[],
  req: { date: string; time: string; guests: number },
  now = new Date(),
): Promise<Availability> {
  if (!Number.isInteger(req.guests) || req.guests < 1 || req.guests > r.max_party) {
    throw new UserError(`As reservas online são para 1 a ${r.max_party} pessoas. Para grupos maiores, contacte o restaurante.`);
  }
  if (!validDate(req.date)) throw new UserError('Escolha uma data válida.');
  if (!validTime(req.time)) throw new UserError('Escolha uma hora válida.');

  const slots = daySlots(r, hours, req.date, now);
  if (slots.includes(req.time) && (await freeTable(db, r.id, req.date, req.time, r.seating_minutes, req.guests)))
    return { available: true };

  const first = today(now);
  const reason =
    req.date < first
      ? 'Essa data já passou.'
      : req.date > addDays(first, r.max_days_ahead)
        ? `As reservas podem ser feitas com até ${r.max_days_ahead} dias de antecedência.`
        : !hours.some((h) => h.weekday === weekdayOf(req.date))
          ? 'O restaurante está fechado nesse dia.'
          : !slots.includes(req.time)
            ? 'Esse horário não está disponível para reservas online.'
            : `Não há mesa para ${req.guests} disponível às ${req.time}.`;

  const sameDay = await openSlots(db, r, hours, req.date, req.guests, now);
  if (sameDay.length)
    return { available: false, reason, alternatives: nearest(sameDay, req.time, 4).map((time) => ({ date: req.date, time })) };

  const start = req.date < first ? first : req.date;
  for (let i = req.date < first ? 0 : 1; i <= 7; i++) {
    const date = addDays(start, i);
    const open = await openSlots(db, r, hours, date, req.guests, now);
    if (open.length) return { available: false, reason, alternatives: nearest(open, req.time, 3).map((time) => ({ date, time })) };
  }
  return { available: false, reason, alternatives: [] };
}

// ---------- booking ----------
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols, no 0/O/1/I
const newCode = () => [...randomBytes(10)].map((b) => CODE_ALPHABET[b % 32]).join('');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type BookingInput = { date: string; time: string; guests: number; name: string; email: string; phone?: string; notes?: string };

/** Rechecks availability inside a write transaction, saves the reservation and queues the guest confirmation. */
export async function book(db: Database, restaurantId: number, input: BookingInput, now = new Date()) {
  const name = input.name.trim(),
    email = input.email.trim(),
    phone = (input.phone || '').trim(),
    notes = (input.notes || '').trim();
  if (!name || name.length > 100) throw new UserError('Introduza o seu nome (até 100 caracteres).');
  if (!EMAIL.test(email) || email.length > 254) throw new UserError('Introduza um endereço de email válido.');
  if (phone.length > 30 || !/^[+\d\s().-]*$/.test(phone)) throw new UserError('Introduza um número de telefone válido.');
  if (notes.length > 500) throw new UserError('As observações devem ter no máximo 500 caracteres.');

  return db.transaction(async (db) => {
    const r = await getRestaurant(db, 'id', restaurantId);
    if (!r) throw new UserError('Restaurante não encontrado.');
    const open = await bookable(db, r);
    if (!open.ok) throw new UserError(open.reason);
    const check = await checkAvailability(db, r, await getHours(db, r.id), input, now);
    if (!check.available) throw new UserError(`${check.reason} Escolha outro horário.`);
    const table = (await freeTable(db, r.id, input.date, input.time, r.seating_minutes, input.guests))!;
    const code = newCode();
    const id = Number(
      (
        await db
          .prepare(
            `INSERT INTO reservations(restaurant_id,table_id,name,email,phone,notes,date,time,guests,duration,status,code,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,'confirmed',?,?)`,
          )
          .run(r.id, table, name, email, phone, notes, input.date, input.time, input.guests, r.seating_minutes, code, Date.now())
      ).lastInsertRowid,
    );
    await db
      .prepare(
        "INSERT INTO notifications(restaurant_id,reservation_id,channel,recipient,subject,body,reply_to,created_at) VALUES(?,?,'email',?,?,?,?,?)",
      )
      .run(
        r.id,
        id,
        email,
        `A sua mesa no restaurante ${r.name} está confirmada`,
        `Olá ${name},\n\nA sua mesa para ${input.guests} pessoas no restaurante ${r.name}, em ${formatDate(input.date)} às ${input.time}, está confirmada.\nReferência: ${code}\n\nPara alterar ou cancelar, responda a este email ou contacte ${r.name}${r.phone ? ` pelo ${r.phone}` : ''}.`,
        r.email,
        Date.now(),
      );
    await log(db, r.id, 'guest', 'reservation.created', `${input.guests} pessoas · ${input.date} ${input.time} · ${code}`);
    return { id, code };
  }, restaurantId);
}

/** Staff moves a booking to another table; capacity and overlaps are enforced. */
export function assignTable(db: Database, restaurantId: number, reservationId: number, tableId: number, actor: string) {
  return db.transaction(async (db) => {
    const res = (await db
      .prepare('SELECT id,date,time,guests,duration,status,table_id FROM reservations WHERE id=? AND restaurant_id=?')
      .get(reservationId, restaurantId)) as
      { id: number; date: string; time: string; guests: number; duration: number; status: ReservationStatus; table_id: number } | undefined;
    if (!res) throw new UserError('Reserva não encontrada.');
    if (res.status !== 'confirmed' && res.status !== 'seated')
      throw new UserError('Só é possível mudar a mesa de reservas confirmadas ou com clientes sentados.');
    const table = (await db
      .prepare('SELECT id,name,capacity FROM tables WHERE id=? AND restaurant_id=? AND archived=0')
      .get(tableId, restaurantId)) as { id: number; name: string; capacity: number } | undefined;
    if (!table) throw new UserError('Mesa não encontrada.');
    if (table.capacity < res.guests)
      throw new UserError(`${table.name} tem ${table.capacity} lugares; este grupo tem ${res.guests} pessoas.`);
    const start = toMinutes(res.time);
    const clash = await db
      .prepare(
        `SELECT 1 FROM reservations r WHERE r.table_id=? AND r.date=? AND r.id<>? AND r.status IN ${ACTIVE} AND ${START} < ? AND ? < ${START} + r.duration`,
      )
      .get(table.id, res.date, res.id, start + res.duration, start);
    if (clash) throw new UserError(`${table.name} já está reservada nesse horário.`);
    const blocked = await db
      .prepare(`SELECT 1 FROM tables t WHERE t.id=? AND ${BLOCKED}`)
      .get(table.id, res.date, start + res.duration, start);
    if (blocked) throw new UserError(`${table.name} está indisponível nesse horário.`);
    await db.prepare('UPDATE reservations SET table_id=? WHERE id=?').run(table.id, res.id);
    await log(db, restaurantId, actor, 'reservation.table_assigned', `#${res.id} → ${table.name}`);
  }, restaurantId);
}

/** Booking outcomes. Cancelled, completed and no-show bookings stop holding their table. */
export const TRANSITIONS: Record<string, ReservationStatus[]> = {
  seated: ['confirmed'],
  completed: ['seated'],
  cancelled: ['confirmed'],
  no_show: ['confirmed'],
};

export async function setStatus(db: Database, restaurantId: number, reservationId: number, status: string, actor: string) {
  return db.transaction(async (db) => {
    const from = TRANSITIONS[status];
    if (!from) throw new UserError('Estado desconhecido.');
    const changed = (
      await db
        .prepare(`UPDATE reservations SET status=? WHERE id=? AND restaurant_id=? AND status IN (${from.map(() => '?').join(',')})`)
        .run(status, reservationId, restaurantId, ...from)
    ).changes;
    if (changed) await log(db, restaurantId, actor, `reservation.${status}`, `#${reservationId}`);
    return changed > 0;
  }, restaurantId);
}
