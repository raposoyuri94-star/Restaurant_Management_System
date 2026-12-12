'use server';
import { redirect } from 'next/navigation';
import { database, verify, log, message, UserError, type SubscriptionStatus } from '../../lib/db.ts';
import { startSession, endSession, requireAdmin } from '../../lib/auth.ts';
import { choosePlan, setSubscriptionStatus } from '../../lib/restaurants.ts';
import { isPlatformOwner } from '../../lib/platform-owner.ts';

const field = (f: FormData, name: string) => String(f.get(name) ?? '').trim();

export async function adminLogin(form: FormData) {
  const email = field(form, 'email').toLowerCase(),
    password = field(form, 'password');
  const admin = (await database().prepare('SELECT id,password FROM admins WHERE email=?').get(email)) as
    { id: number; password: string } | undefined;
  const ok = isPlatformOwner(email) && !!admin && password.length <= 128 && verify(password, admin.password);
  if (ok) await startSession('admin', admin!.id);
  redirect(ok ? '/admin' : '/admin/login?error=' + encodeURIComponent('O email ou a palavra-passe está incorrecto.'));
}

export async function adminLogout() {
  await endSession('admin');
  redirect('/admin/login');
}

export async function setRestaurantStatusAction(form: FormData) {
  const admin = await requireAdmin();
  const id = Number(field(form, 'id')),
    status = field(form, 'status');
  if (status === 'active' || status === 'suspended') {
    const changed = (await database().prepare('UPDATE restaurants SET status=? WHERE id=? AND status<>?').run(status, id, status)).changes;
    if (changed) await log(database(), id, `admin:${admin.email}`, status === 'active' ? 'restaurant.reactivated' : 'restaurant.suspended');
  }
  redirect('/admin?saved=1');
}

export async function adminSubscriptionAction(form: FormData) {
  const admin = await requireAdmin();
  const id = Number(field(form, 'id'));
  let target = '/admin/subscriptions?saved=1';
  try {
    await database().transaction(async (db) => {
      if (!(await db.prepare('SELECT 1 FROM restaurants WHERE id=?').get(id))) throw new UserError('Restaurante não encontrado.');
      const actor = `admin:${admin.email}`;
      await choosePlan(db, id, field(form, 'plan'), actor);
      await setSubscriptionStatus(db, id, field(form, 'status') as SubscriptionStatus, actor);
    }, id);
  } catch (e) {
    target = '/admin/subscriptions?error=' + encodeURIComponent(message(e, 'Não foi possível actualizar a subscrição.'));
  }
  redirect(target);
}
