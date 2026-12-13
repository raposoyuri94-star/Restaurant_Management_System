'use server';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { isLimited, hit, clear, clientAddress, MINUTE } from '../../lib/rate-limit.ts';
import { database, verify, log, message, UserError, type SubscriptionStatus } from '../../lib/db.ts';
import { startSession, endSession, requireAdmin } from '../../lib/auth.ts';
import { choosePlan, setSubscriptionStatus, recordPayment, createRestaurant } from '../../lib/restaurants.ts';
import { createPasswordReset, invitationEmail, INVITE_LIFETIME } from '../../lib/passwords.ts';
import { sendEmail, emailConfigured, appUrl } from '../../lib/email.ts';
import { randomBytes } from 'node:crypto';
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

/** The Nexzo agency opens an account for a restaurant it signed. The owner gets a link to choose their own password. */
export async function adminCreateRestaurantAction(form: FormData) {
  const admin = await requireAdmin();
  const actor = `admin:${admin.email}`;
  const email = field(form, 'email').toLowerCase();
  let target: string;
  try {
    const db = database();
    const invite = await db.transaction(async (db) => {
      // A random password nobody knows; the owner sets theirs from the link.
      const id = await createRestaurant(db, { name: field(form, 'name'), email, password: randomBytes(32).toString('hex') });
      await choosePlan(db, id, field(form, 'plan'), actor);
      if (form.get('activate')) await setSubscriptionStatus(db, id, 'active', actor);
      await log(db, id, actor, 'restaurant.created_by_admin');
      return (await createPasswordReset(db, email, Date.now(), INVITE_LIFETIME))!;
    });
    const link = `${appUrl()}/reset?token=${invite.token}`;
    const sent = emailConfigured()
      ? await sendEmail({ to: email, ...invitationEmail(invite.account.name, link, `${appUrl()}/?mode=login`) })
      : { ok: false as const, error: 'Email não configurado.', retry: false };
    if (!sent.ok) console.error('Invitation email failed:', sent.error);
    // Without email, the admin sends the link themselves (WhatsApp, SMS). It is shown once, on the next page.
    target = '/admin?created=' + encodeURIComponent(invite.account.name) + (sent.ok ? '&sent=1' : '&link=' + encodeURIComponent(link));
  } catch (e) {
    target = '/admin?error=' + encodeURIComponent(message(e, 'Não foi possível criar o restaurante.'));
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
