import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './database.ts';
import type { Database } from '../lib/db.ts';
import { verify } from '../lib/db.ts';
import { createRestaurant } from '../lib/restaurants.ts';
import { deliverPending } from '../lib/notifications.ts';
import { sendEmail, type Email, type SendResult } from '../lib/email.ts';
import { createPasswordReset, resetTokenUsable, resetPassword, changePassword } from '../lib/passwords.ts';

async function queue(db: Database, restaurantId: number, count: number) {
  for (let i = 0; i < count; i++)
    await db
      .prepare("INSERT INTO notifications(restaurant_id,channel,recipient,subject,body,reply_to,created_at) VALUES(?,'email',?,?,?,?,?)")
      .run(restaurantId, `guest${i}@example.com`, 'Confirmada', 'Olá', 'casa@example.com', Date.now());
}
const statuses = async (db: Database) =>
  ((await db.prepare('SELECT status,attempts FROM notifications ORDER BY id').all()) as { status: string; attempts: number }[]).map(
    (n) => `${n.status}:${n.attempts}`,
  );

test('queued emails are sent once, retried on temporary failures and given up after 5 attempts', async () => {
  const db = await testDatabase();
  const id = await createRestaurant(db, { name: 'Casa', email: 'casa@example.com', password: 'a-long-password' });
  await queue(db, id, 3);

  assert.equal(await deliverPending(db, async () => ({ ok: true }), Date.now(), false), 0); // not configured: untouched
  assert.deepEqual(await statuses(db), ['queued:0', 'queued:0', 'queued:0']);

  const sent: Email[] = [];
  const outcomes: SendResult[] = [{ ok: true }, { ok: false, error: 'Resend 500', retry: true }, { ok: false, error: 'Resend 422', retry: false }];
  await deliverPending(db, async (e) => (sent.push(e), outcomes[sent.length - 1]), Date.now(), true);
  assert.deepEqual(await statuses(db), ['sent:1', 'queued:1', 'failed:1']);
  assert.equal(sent[0].replyTo, 'casa@example.com');
  assert.match(sent[0].idempotencyKey!, /^notification-\d+$/);

  // the temporary failure keeps being retried until the 5th attempt
  for (let i = 0; i < 6; i++) await deliverPending(db, async () => ({ ok: false, error: 'down', retry: true }), Date.now(), true);
  assert.deepEqual(await statuses(db), ['sent:1', 'failed:5', 'failed:1']);
  await db.close();
});

test('concurrent deliveries never send the same email twice, and interrupted ones are picked up again', async () => {
  const db = await testDatabase();
  const id = await createRestaurant(db, { name: 'Casa', email: 'casa@example.com', password: 'a-long-password' });
  await queue(db, id, 10);
  const recipients: string[] = [];
  const slow = async (e: Email): Promise<SendResult> => {
    recipients.push(e.to);
    await new Promise((r) => setTimeout(r, 5));
    return { ok: true };
  };
  await Promise.all([deliverPending(db, slow, Date.now(), true), deliverPending(db, slow, Date.now(), true)]);
  assert.equal(recipients.length, 10);
  assert.equal(new Set(recipients).size, 10);

  // a claim left behind by a crashed server is retried after 10 minutes, not before
  await queue(db, id, 1);
  await db.prepare("UPDATE notifications SET status='sending',claimed_at=? WHERE status='queued'").run(Date.now());
  assert.equal(await deliverPending(db, slow, Date.now(), true), 0);
  assert.equal(await deliverPending(db, slow, Date.now() + 11 * 60_000, true), 1);
  await db.close();
});

test('the Resend request carries the sender, reply-to and idempotency key', async () => {
  const original = globalThis.fetch;
  const env = { key: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM };
  try {
    delete process.env.RESEND_API_KEY;
    assert.deepEqual(await sendEmail({ to: 'a@example.com', subject: 's', text: 't' }), {
      ok: false,
      error: 'Email não configurado (RESEND_API_KEY / EMAIL_FROM).',
      retry: true,
    });
    process.env.RESEND_API_KEY = 're_test';
    process.env.EMAIL_FROM = 'Nexzo Reservas <reservas@example.com>';
    let request: { url: string; init: RequestInit } | undefined;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      request = { url, init };
      return new Response('{"id":"1"}', { status: 200 });
    }) as typeof fetch;
    assert.deepEqual(await sendEmail({ to: 'a@example.com', subject: 's', text: 't', replyTo: 'r@example.com', idempotencyKey: 'k1' }), { ok: true });
    assert.equal(request!.url, 'https://api.resend.com/emails');
    const headers = request!.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer re_test');
    assert.equal(headers['Idempotency-Key'], 'k1');
    assert.deepEqual(JSON.parse(String(request!.init.body)), {
      from: 'Nexzo Reservas <reservas@example.com>',
      to: ['a@example.com'],
      subject: 's',
      text: 't',
      reply_to: 'r@example.com',
    });

    globalThis.fetch = (async () => new Response('{"message":"invalid"}', { status: 422 })) as typeof fetch;
    assert.equal(((await sendEmail({ to: 'a@example.com', subject: 's', text: 't' })) as { retry: boolean }).retry, false);
    globalThis.fetch = (async () => new Response('busy', { status: 503 })) as typeof fetch;
    assert.equal(((await sendEmail({ to: 'a@example.com', subject: 's', text: 't' })) as { retry: boolean }).retry, true);
  } finally {
    globalThis.fetch = original;
    if (env.key === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = env.key;
    if (env.from === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = env.from;
  }
});

test('password reset links work once, for one hour, and sign the account out everywhere', async () => {
  const db = await testDatabase();
  const id = await createRestaurant(db, { name: 'Casa', email: 'casa@example.com', password: 'old-password-1' });
  await db.prepare('INSERT INTO sessions(token,restaurant_id,expires) VALUES(?,?,?)').run('s1', id, Date.now() + 1e6);
  assert.equal(await createPasswordReset(db, 'nobody@example.com'), undefined);

  const first = (await createPasswordReset(db, ' CASA@example.com '))!;
  const second = (await createPasswordReset(db, 'casa@example.com'))!;
  assert.equal(await resetTokenUsable(db, first.token), false); // replaced by the newer link
  assert.equal(await resetTokenUsable(db, second.token), true);
  const stored = await db.prepare('SELECT token_hash FROM password_resets').get();
  assert.notEqual(stored?.token_hash, second.token); // only a hash is stored

  await assert.rejects(async () => await resetPassword(db, second.token, 'short', 'short'), /10 a 128/);
  await assert.rejects(async () => await resetPassword(db, second.token, 'new-password-1', 'new-password-2'), /não são iguais/);
  await resetPassword(db, second.token, 'new-password-1', 'new-password-1');
  const row = await db.prepare('SELECT password FROM restaurants WHERE id=?').get(id);
  assert.ok(verify('new-password-1', String(row!.password)));
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE restaurant_id=?').get(id))!.n, 0);
  await assert.rejects(async () => await resetPassword(db, second.token, 'other-password-1', 'other-password-1'), /já foi usado ou expirou/);

  const late = (await createPasswordReset(db, 'casa@example.com', Date.now() - 61 * 60_000))!;
  assert.equal(await resetTokenUsable(db, late.token), false);
  await assert.rejects(async () => await resetPassword(db, 'not-a-token', 'x-password-1', 'x-password-1'), /já foi usado ou expirou/);
  await db.close();
});

test('owners change their password with the current one, ending other sessions', async () => {
  const db = await testDatabase();
  const id = await createRestaurant(db, { name: 'Casa', email: 'casa@example.com', password: 'old-password-1' });
  await db.prepare('INSERT INTO sessions(token,restaurant_id,expires) VALUES(?,?,?)').run('phone', id, Date.now() + 1e6);
  const pending = (await createPasswordReset(db, 'casa@example.com'))!;
  await assert.rejects(async () => await changePassword(db, id, 'wrong-password', 'new-password-1', 'new-password-1'), /actual está incorrecta/);
  await assert.rejects(async () => await changePassword(db, id, 'old-password-1', 'old-password-1', 'old-password-1'), /diferente/);
  await changePassword(db, id, 'old-password-1', 'new-password-1', 'new-password-1');
  const row = await db.prepare('SELECT password FROM restaurants WHERE id=?').get(id);
  assert.ok(verify('new-password-1', String(row!.password)));
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sessions').get())!.n, 0);
  assert.equal(await resetTokenUsable(db, pending.token), false); // an old reset link can't undo the change
  await db.close();
});
