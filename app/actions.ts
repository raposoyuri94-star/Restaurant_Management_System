'use server';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { deliverPending } from '../lib/notifications.ts';
import { sendEmail, emailConfigured, appUrl } from '../lib/email.ts';
import {
  createPasswordReset,
  resetPassword,
  changePassword,
  passwordResetEmail,
  passwordChangedEmail,
} from '../lib/passwords.ts';
import { isLimited, hit, clear, clientAddress, MINUTE } from '../lib/rate-limit.ts';
import { database, verify, message, UserError, type Hours, type Restaurant } from '../lib/db.ts';
import { startSession, endSession, requireRestaurant } from '../lib/auth.ts';
import { book, assignTable, setStatus, getRestaurant } from '../lib/booking.ts';
import {
  createRestaurant,
  validateCredentials,
  advanceOnboarding,
  saveProfile,
  saveSetup,
  addTable,
  removeTable,
  saveBrand,
  setTableOnline,
  blockTable,
  unblockTable,
  choosePlan,
  startFirstPeriod,
  ownerSetSubscription,
} from '../lib/restaurants.ts';

const field = (f: FormData, name: string) => String(f.get(name) ?? '').trim();
const visitor = async () => {
  const h = await headers();
  return clientAddress(h.get('x-forwarded-for'), h.get('x-real-ip'));
};
const TOO_MANY = 'Demasiadas tentativas. Aguarde alguns minutos e tente novamente.';
const int = (f: FormData, name: string) => Number(field(f, name));

/** Only same-site relative paths, so a forged `back` field can't redirect off-site. */
function safePath(value: string, fallback: string) {
  return value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') ? value : fallback;
}
function withParams(path: string, params: Record<string, string>) {
  const [base, query = ''] = path.split('?');
  const search = new URLSearchParams(query);
  for (const key of ['error', 'saved']) search.delete(key);
  for (const [k, v] of Object.entries(params)) search.set(k, v);
  const s = search.toString();
  return s ? `${base}?${s}` : base;
}
/** Runs a mutation, then redirects back with `saved` or `error`. (redirect() must stay outside try/catch.) */
async function attempt(back: string, work: () => void | string | Promise<void | string>, savedKey = '1'): Promise<never> {
  let target: string;
  try {
    const next = await work();
    target = typeof next === 'string' ? next : withParams(back, { saved: savedKey });
  } catch (e) {
    target = withParams(back, { error: message(e, 'Ocorreu um erro. Tente novamente.') });
  }
  redirect(target);
}

// ---------- account ----------
export async function signup(form: FormData) {
  const email = field(form, 'email').toLowerCase();
  let error = '';
  try {
    if (hit('signup:' + (await visitor()), 5, 60 * MINUTE)) throw new UserError(TOO_MANY);
    const id = await createRestaurant(database(), { name: field(form, 'name'), email, password: field(form, 'password') });
    await startSession('owner', id);
  } catch (e) {
    error = message(e, 'Não foi possível criar a conta.');
  }
  redirect(error ? '/?mode=signup&error=' + encodeURIComponent(error) : '/onboarding');
}

export async function login(form: FormData) {
  const email = field(form, 'email').toLowerCase(),
    password = field(form, 'password');
  let error = '';
  try {
    const address = 'login-ip:' + (await visitor());
    if (isLimited('login:' + email, 5) || isLimited(address, 30)) throw new UserError(TOO_MANY);
    validateCredentials(email, password);
    const r = (await database().prepare('SELECT id,password FROM restaurants WHERE email=?').get(email)) as
      Pick<Restaurant, 'id' | 'password'> | undefined;
    if (!r || !verify(password, r.password)) {
      hit('login:' + email, 5, 15 * MINUTE);
      hit(address, 30, 15 * MINUTE);
      error = 'O email ou a palavra-passe está incorrecto.';
    } else {
      clear('login:' + email);
      await startSession('owner', r.id);
    }
  } catch (e) {
    error = message(e, 'Não foi possível entrar.');
  }
  redirect(error ? '/?error=' + encodeURIComponent(error) : '/dashboard');
}

export async function logout() {
  await endSession('owner');
  redirect('/');
}

// ---------- passwords ----------
/** Same reply whether or not the email has an account; the email itself is sent after the response. */
export async function requestPasswordResetAction(form: FormData) {
  const email = field(form, 'email').toLowerCase();
  const address = await visitor();
  if (hit('reset:' + email, 3, 60 * MINUTE) || hit('reset-ip:' + address, 10, 60 * MINUTE))
    redirect('/?mode=forgot&error=' + encodeURIComponent(TOO_MANY));
  after(async () => {
    try {
      const reset = await createPasswordReset(database(), email);
      if (!reset) return;
      const link = `${appUrl()}/reset?token=${reset.token}`;
      if (!emailConfigured() && process.env.NODE_ENV !== 'production') {
        console.log(`[email não configurado] Link para redefinir a palavra-passe de ${email}: ${link}`);
        return;
      }
      const result = await sendEmail({ to: reset.account.email, ...passwordResetEmail(reset.account.name, link) });
      if (!result.ok) console.error('Password reset email failed:', result.error);
    } catch (e) {
      console.error('Password reset failed:', e);
    }
  });
  redirect('/?mode=forgot&sent=1');
}

export async function resetPasswordAction(form: FormData) {
  const token = field(form, 'token');
  let target = '/?mode=login&reset=1';
  try {
    if (hit('reset-submit:' + (await visitor()), 20, 15 * MINUTE)) throw new UserError(TOO_MANY);
    await resetPassword(database(), token, String(form.get('password') ?? ''), String(form.get('confirm') ?? ''));
  } catch (e) {
    target = `/reset?token=${encodeURIComponent(token)}&error=${encodeURIComponent(message(e, 'Não foi possível alterar a palavra-passe.'))}`;
  }
  redirect(target);
}

export async function changePasswordAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    '/dashboard/settings',
    async () => {
      if (isLimited('password-change:' + r.id, 5)) throw new UserError(TOO_MANY);
      let account;
      try {
        account = await changePassword(
          database(),
          r.id,
          String(form.get('current') ?? ''),
          String(form.get('password') ?? ''),
          String(form.get('confirm') ?? ''),
        );
      } catch (e) {
        hit('password-change:' + r.id, 5, 15 * MINUTE);
        throw e;
      }
      await startSession('owner', r.id); // this device stays signed in; all others were signed out
      after(async () => {
        const result = await sendEmail({ to: account.email, ...passwordChangedEmail(account.name, `${appUrl()}/?mode=forgot`) });
        if (!result.ok && emailConfigured()) console.error('Password change notice failed:', result.error);
      });
    },
    'password',
  );
}

// ---------- onboarding & settings ----------
export async function saveProfileAction(form: FormData) {
  const r = await requireRestaurant();
  const back = safePath(field(form, 'back'), '/onboarding');
  await attempt(
    back,
    async () => {
      await saveProfile(
        database(),
        r.id,
        { name: field(form, 'name'), phone: field(form, 'phone'), address: field(form, 'address'), website: field(form, 'website') },
        r.email,
      );
      if (r.onboarding !== 'done') {
        await advanceOnboarding(database(), r.id, r.onboarding, 'setup');
        return '/onboarding?step=setup';
      }
    },
    'profile',
  );
}

export async function saveSetupAction(form: FormData) {
  const r = await requireRestaurant();
  const back = safePath(field(form, 'back'), '/onboarding?step=setup');
  const hours: Hours[] = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    if (form.get(`day_${weekday}`) === 'on')
      hours.push({ weekday, open: field(form, `open_${weekday}`), close: field(form, `close_${weekday}`) });
  }
  const rules = {
    slot_interval: int(form, 'slot_interval'),
    seating_minutes: int(form, 'seating_minutes'),
    max_party: int(form, 'max_party'),
    max_days_ahead: int(form, 'max_days_ahead'),
    min_notice_minutes: int(form, 'min_notice_minutes'),
  };
  await attempt(
    back,
    async () => {
      await saveSetup(database(), r.id, hours, rules, r.email);
      if (r.onboarding !== 'done') {
        await advanceOnboarding(database(), r.id, r.onboarding, 'plan');
        return '/onboarding?step=plan';
      }
    },
    'setup',
  );
}

export async function addTableAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    safePath(field(form, 'back'), '/dashboard/settings'),
    async () => await addTable(database(), r.id, field(form, 'name'), int(form, 'capacity'), r.email),
    'table',
  );
}

export async function removeTableAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    safePath(field(form, 'back'), '/dashboard/settings'),
    async () => await removeTable(database(), r.id, int(form, 'id'), r.email),
    'table',
  );
}

export async function saveBrandAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    '/dashboard/website',
    async () => {
      await saveBrand(
        database(),
        r.id,
        {
          color: field(form, 'color'),
          label: field(form, 'label'),
          font: field(form, 'font'),
          corners: field(form, 'corners'),
          background: field(form, 'background'),
        },
        r.email,
      );
    },
    'brand',
  );
}

export async function setTableOnlineAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    safePath(field(form, 'back'), '/dashboard/settings'),
    async () => await setTableOnline(database(), r.id, int(form, 'id'), field(form, 'online') === '1', r.email),
    'table',
  );
}

export async function blockTableAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    safePath(field(form, 'back'), '/dashboard'),
    async () =>
      await blockTable(
        database(),
        r.id,
        {
          tableId: int(form, 'id'),
          date: field(form, 'date'),
          from: field(form, 'from'),
          to: field(form, 'to'),
          allDay: form.get('all_day') === 'on',
          reason: field(form, 'reason'),
        },
        r.email,
      ),
    'table',
  );
}

export async function unblockTableAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    safePath(field(form, 'back'), '/dashboard'),
    async () => await unblockTable(database(), r.id, int(form, 'id'), r.email),
    'table',
  );
}

// ---------- subscription ----------
export async function choosePlanAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    safePath(field(form, 'back'), '/dashboard/subscription'),
    async () => {
      await choosePlan(database(), r.id, field(form, 'plan'), r.email);
      if (r.onboarding !== 'done') {
        await advanceOnboarding(database(), r.id, r.onboarding, 'activate');
        return '/onboarding?step=activate';
      }
    },
    'plan',
  );
}

export async function activateSubscriptionAction() {
  const r = await requireRestaurant();
  await attempt('/onboarding?step=activate', async () => {
    await startFirstPeriod(database(), r.id, r.email);
    await advanceOnboarding(database(), r.id, r.onboarding, 'done');
    return '/dashboard?welcome=1';
  });
}

/** Owners may cancel or resume their own subscription; other statuses are set by the platform admin. */
export async function ownerSubscriptionAction(form: FormData) {
  const r = await requireRestaurant();
  const status = field(form, 'status');
  await attempt(
    '/dashboard/subscription',
    async () => await ownerSetSubscription(database(), r.id, status, r.email),
    'subscription',
  );
}

// ---------- reservations (staff) ----------
export async function updateReservationAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    safePath(field(form, 'back'), '/dashboard'),
    async () => {
      await setStatus(database(), r.id, int(form, 'id'), field(form, 'status'), r.email);
    },
    'reservation',
  );
}

export async function assignTableAction(form: FormData) {
  const r = await requireRestaurant();
  await attempt(
    safePath(field(form, 'back'), '/dashboard'),
    async () => await assignTable(database(), r.id, int(form, 'id'), int(form, 'table'), r.email),
    'reservation',
  );
}

// ---------- public booking ----------
export async function reserveAction(form: FormData) {
  const slug = field(form, 'slug');
  const surface = field(form, 'surface') === 'embed' ? 'embed' : 'book';
  const base = `/${surface}/${encodeURIComponent(slug)}`;
  const request = { date: field(form, 'date'), time: field(form, 'time'), guests: int(form, 'guests') };
  let target: string;
  try {
    const restaurant = await getRestaurant(database(), 'slug', slug);
    if (!restaurant) throw new Error('missing');
    const bookingKey = `book:${restaurant.id}:${await visitor()}`;
    if (isLimited(bookingKey, 20))
      throw new UserError('Já fez várias reservas a partir desta ligação. Aguarde um pouco ou contacte o restaurante.');
    const { code } = await book(database(), restaurant.id, {
      ...request,
      name: field(form, 'name'),
      email: field(form, 'email'),
      phone: field(form, 'phone'),
      notes: field(form, 'notes'),
    });
    hit(bookingKey, 20, 60 * MINUTE);
    after(() => deliverPending(database()).catch((e) => console.error('Email delivery failed:', e)));
    target = `${base}?ref=${code}`;
  } catch (e) {
    const params = new URLSearchParams({
      date: request.date,
      time: request.time,
      guests: String(request.guests),
      error: message(e, 'Não foi possível concluir a reserva. Tente novamente.'),
    });
    target = `${base}?${params}`;
  }
  redirect(target);
}
