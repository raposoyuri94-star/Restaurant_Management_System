'use server';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { isLimited, hit, clear, clientAddress, MINUTE } from '../../lib/rate-limit.ts';
import { database, verify, log, message, UserError, type SubscriptionStatus } from '../../lib/db.ts';
import { startSession, endSession, requireAdmin } from '../../lib/auth.ts';
import { choosePlan, setSubscriptionStatus, recordPayment } from '../../lib/restaurants.ts';
import { isPlatformOwner } from '../../lib/platform-owner.ts';

const field = (f: FormData, name: string) => String(f.get(name) ?? '').trim();

export async function adminLogin(form: FormData) {
  const email = field(form, 'email').toLowerCase(),
    password = field(form, 'password');
  // 5 failures per address in 15 minutes; a high overall ceiling slows attacks spread over many addresses.
  const h = await headers();
  const address = 'admin-ip:' + clientAddress(h.get('x-forwarded-for'), h.get('x-real-ip'));
  if (isLimited(address, 5) || isLimited('admin-login', 50))
    redirect('/admin/login?error=' + encodeURIComponent('Demasiadas tentativas. Aguarde 15 minutos e tente novamente.'));
  const admin = (await database().prepare('SELECT id,password FROM admins WHERE email=?').get(email)) as
    { id: number; password: string } | undefined;
  let ok = false;
  try {
    ok = isPlatformOwner(email) && !!admin && password.length <= 128 && verify(password, admin.password);
  } catch {}
  if (ok) {
    clear('admin-login');
    await startSession('admin', admin!.id);
  } else {
    hit(address, 5, 15 * MINUTE);
    hit('admin-login', 50, 15 * MINUTE);
  }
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

export async function recordPaymentAction(form: FormData) {
  const admin = await requireAdmin();
  let target = '/admin/subscriptions?saved=payment';
  try {
    await recordPayment(database(), Number(field(form, 'id')), `admin:${admin.email}`);
  } catch (e) {
    target = '/admin/subscriptions?error=' + encodeURIComponent(message(e, 'Não foi possível registar o pagamento.'));
  }
  redirect(target);
}
