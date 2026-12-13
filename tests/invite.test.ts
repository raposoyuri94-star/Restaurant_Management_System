import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './database.ts';
import { createRestaurant, choosePlan, setSubscriptionStatus } from '../lib/restaurants.ts';
import { getSubscription } from '../lib/booking.ts';
import { createPasswordReset, resetPassword, resetTokenUsable, invitationEmail, INVITE_LIFETIME } from '../lib/passwords.ts';
import { verify } from '../lib/db.ts';

const DAY = 86_400_000;

test('an account created by the admin is active and its owner sets the password from a week-long link', async () => {
  const db = await testDatabase();
  const now = Date.now();
  const id = await createRestaurant(db, { name: 'Contrato', email: 'contrato@example.com', password: 'f'.repeat(64) });
  await choosePlan(db, id, 'growth', 'admin');
  await setSubscriptionStatus(db, id, 'active', 'admin');
  assert.equal((await getSubscription(db, id))!.status, 'active');

  const invite = (await createPasswordReset(db, 'contrato@example.com', now, INVITE_LIFETIME))!;
  assert.equal(await resetTokenUsable(db, invite.token, now + 6 * DAY), true);
  assert.equal(await resetTokenUsable(db, invite.token, now + 8 * DAY), false);
  // the ordinary reset link still lasts an hour
  const reset = (await createPasswordReset(db, 'contrato@example.com', now))!;
  assert.equal(await resetTokenUsable(db, reset.token, now + 2 * 60 * 60_000), false);

  const fresh = (await createPasswordReset(db, 'contrato@example.com', now, INVITE_LIFETIME))!;
  await resetPassword(db, fresh.token, 'my-own-password', 'my-own-password', now + 3 * DAY);
  const row = await db.prepare('SELECT password FROM restaurants WHERE id=?').get(id);
  assert.equal(verify('my-own-password', String(row!.password)), true);
  assert.equal(await resetTokenUsable(db, fresh.token, now + 3 * DAY), false);

  const email = invitationEmail('Contrato', 'https://example.test/reset?token=x', 'https://example.test/?mode=login');
  assert.match(email.text, /7 dias/);
  assert.match(email.text, /reset\?token=x/);
});
