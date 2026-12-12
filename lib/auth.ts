import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { randomBytes } from 'node:crypto';
import { database, RESTAURANT_COLUMNS, type PublicRestaurant } from './db.ts';
import { platformOwnerEmail } from './platform-owner.ts';

export const OWNER_COOKIE = 'nexzo_session';
export const ADMIN_COOKIE = 'nexzo_admin';
const WEEK = 604_800;

export async function startSession(kind: 'owner' | 'admin', id: number) {
  const token = randomBytes(32).toString('hex');
  const db = database();
  const now = Date.now();
  await db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
  await db.prepare('DELETE FROM admin_sessions WHERE expires<=?').run(now);
  if (kind === 'owner')
    await db.prepare('INSERT INTO sessions(token,restaurant_id,expires) VALUES(?,?,?)').run(token, id, Date.now() + WEEK * 1000);
  else await db.prepare('INSERT INTO admin_sessions(token,admin_id,expires) VALUES(?,?,?)').run(token, id, Date.now() + WEEK * 1000);
  (await cookies()).set(kind === 'owner' ? OWNER_COOKIE : ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: WEEK,
  });
}

export async function endSession(kind: 'owner' | 'admin') {
  const jar = await cookies();
  const name = kind === 'owner' ? OWNER_COOKIE : ADMIN_COOKIE;
  await database()
    .prepare(`DELETE FROM ${kind === 'owner' ? 'sessions' : 'admin_sessions'} WHERE token=?`)
    .run(jar.get(name)?.value || '');
  jar.delete(name);
}

export async function currentRestaurant() {
  const token = (await cookies()).get(OWNER_COOKIE)?.value;
  if (!token) return undefined;
  const cols = RESTAURANT_COLUMNS.split(',')
    .map((c) => 'r.' + c)
    .join(',');
  return (await database()
    .prepare(`SELECT ${cols} FROM restaurants r JOIN sessions s ON s.restaurant_id=r.id WHERE s.token=? AND s.expires>?`)
    .get(token, Date.now())) as PublicRestaurant | undefined;
}

/** Signed-in owner, or redirect to sign-in. Use in every owner page and action. */
export async function requireRestaurant() {
  const restaurant = await currentRestaurant();
  if (!restaurant) redirect('/');
  return restaurant;
}

export async function currentAdmin() {
  const owner = platformOwnerEmail();
  if (!owner) return undefined;
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return undefined;
  return (await database()
    .prepare('SELECT a.id,a.email FROM admins a JOIN admin_sessions s ON s.admin_id=a.id WHERE s.token=? AND s.expires>? AND lower(a.email)=?')
    .get(token, Date.now(), owner)) as { id: number; email: string } | undefined;
}

export async function requireAdmin() {
  const admin = await currentAdmin();
  if (!admin) redirect('/admin/login');
  return admin;
}
