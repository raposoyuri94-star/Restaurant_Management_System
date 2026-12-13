import type { Database } from './db.ts';
import { createHash, randomBytes } from 'node:crypto';
import { UserError, hash, verify, log } from './db.ts';

const RESET_LIFETIME = 60 * 60_000; // one hour
export const INVITE_LIFETIME = 7 * 24 * 60 * 60_000; // a week, for accounts the Nexzo agency creates
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const validToken = (token: string) => /^[a-f0-9]{64}$/.test(token);

export function validateNewPassword(password: string, confirm: string) {
  if (password.length < 10 || password.length > 128) throw new UserError('Use uma palavra-passe com 10 a 128 caracteres.');
  if (password !== confirm) throw new UserError('As duas palavras-passe não são iguais.');
}

/** Creates a reset link token (one hour by default) for the account with this email, replacing earlier ones.
 *  Returns nothing for unknown emails; callers show the same message either way. */
export async function createPasswordReset(db: Database, email: string, now = Date.now(), lifetime = RESET_LIFETIME) {
  const account = (await db.prepare('SELECT id,name,email FROM restaurants WHERE email=?').get(email.trim().toLowerCase())) as
    { id: number; name: string; email: string } | undefined;
  if (!account) return undefined;
  const token = randomBytes(32).toString('hex');
  await db.transaction(async (tx) => {
    await tx.prepare('DELETE FROM password_resets WHERE restaurant_id=? OR expires<=?').run(account.id, now);
    await tx
      .prepare('INSERT INTO password_resets(token_hash,restaurant_id,expires,created_at) VALUES(?,?,?,?)')
      .run(digest(token), account.id, now + lifetime, now);
    await log(tx, account.id, account.email, 'restaurant.password_reset_requested');
  }, account.id);
  return { token, account };
}

/** True while the link can still be used. */
export async function resetTokenUsable(db: Database, token: string, now = Date.now()) {
  if (!validToken(token)) return false;
  return !!(await db
    .prepare('SELECT 1 FROM password_resets WHERE token_hash=? AND used_at IS NULL AND expires>?')
    .get(digest(token), now));
}

/** Sets the new password, uses up the link and signs the account out everywhere. */
export async function resetPassword(db: Database, token: string, password: string, confirm: string, now = Date.now()) {
  validateNewPassword(password, confirm);
  const expired = new UserError('Este link já foi usado ou expirou. Peça um novo link.');
  if (!validToken(token)) throw expired;
  return db.transaction(async (tx) => {
    const row = (await tx
      .prepare(
        `SELECT p.restaurant_id,r.email,r.name FROM password_resets p JOIN restaurants r ON r.id=p.restaurant_id
         WHERE p.token_hash=? AND p.used_at IS NULL AND p.expires>? FOR UPDATE OF p`,
      )
      .get(digest(token), now)) as { restaurant_id: number; email: string; name: string } | undefined;
    if (!row) throw expired;
    await tx.prepare('UPDATE restaurants SET password=? WHERE id=?').run(hash(password), row.restaurant_id);
    await tx.prepare('UPDATE password_resets SET used_at=? WHERE restaurant_id=? AND used_at IS NULL').run(now, row.restaurant_id);
    await tx.prepare('DELETE FROM sessions WHERE restaurant_id=?').run(row.restaurant_id);
    await log(tx, row.restaurant_id, row.email, 'restaurant.password_reset');
    return { id: row.restaurant_id, email: row.email, name: row.name };
  });
}

/** A signed-in owner changes their password; every session (other devices included) ends. */
export async function changePassword(db: Database, restaurantId: number, current: string, password: string, confirm: string) {
  return db.transaction(async (tx) => {
    const row = (await tx.prepare('SELECT email,name,password FROM restaurants WHERE id=? FOR UPDATE').get(restaurantId)) as
      { email: string; name: string; password: string } | undefined;
    if (!row) throw new UserError('Conta não encontrada.');
    let ok = false;
    try {
      ok = current.length <= 128 && verify(current, row.password);
    } catch {}
    if (!ok) throw new UserError('A palavra-passe actual está incorrecta.');
    validateNewPassword(password, confirm);
    if (password === current) throw new UserError('Escolha uma palavra-passe diferente da actual.');
    await tx.prepare('UPDATE restaurants SET password=? WHERE id=?').run(hash(password), restaurantId);
    await tx.prepare('DELETE FROM sessions WHERE restaurant_id=?').run(restaurantId);
    await tx.prepare('UPDATE password_resets SET used_at=? WHERE restaurant_id=? AND used_at IS NULL').run(Date.now(), restaurantId);
    await log(tx, restaurantId, row.email, 'restaurant.password_changed');
    return { email: row.email, name: row.name };
  });
}

export const passwordResetEmail = (name: string, link: string) => ({
  subject: 'Redefinir a palavra-passe da Nexzo Reservas',
  text: `Olá,\n\nPediu para redefinir a palavra-passe da conta do restaurante ${name} na Nexzo Reservas.\n\nAbra este link para escolher uma nova palavra-passe (válido durante 1 hora):\n${link}\n\nSe não fez este pedido, ignore este email. A sua palavra-passe não muda.\n\nNexzo Reservas`,
});

export const invitationEmail = (name: string, link: string, login: string) => ({
  subject: `A conta do ${name} na Nexzo Reservas está pronta`,
  text: `Olá,\n\nA Nexzo agency criou a conta do restaurante ${name} na Nexzo Reservas, o sistema de reservas online do seu restaurante.\n\nAbra este link para escolher a sua palavra-passe (válido durante 7 dias):\n${link}\n\nDepois entre em ${login} com este email para configurar o restaurante.\n\nNexzo Reservas`,
});

export const passwordChangedEmail = (name: string, link: string) => ({
  subject: 'A sua palavra-passe da Nexzo Reservas foi alterada',
  text: `Olá,\n\nA palavra-passe da conta do restaurante ${name} na Nexzo Reservas acabou de ser alterada, e todas as sessões foram terminadas.\n\nSe foi você, não precisa de fazer nada.\nSe não foi, redefina a palavra-passe já em ${link} e contacte a Nexzo agency.\n\nNexzo Reservas`,
});
