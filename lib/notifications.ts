import type { Database } from './db.ts';
import { emailConfigured, sendEmail, type Sender } from './email.ts';

const MAX_ATTEMPTS = 5;
const STALE_CLAIM = 10 * 60_000; // a delivery interrupted mid-way (server restart) is picked up again

type Pending = { id: number; recipient: string; subject: string; body: string; reply_to: string; attempts: number };

/** Sends queued emails. Rows are claimed first, so concurrent runs never send the same email twice.
 *  Safe to call often: it returns at once when email isn't configured or nothing is waiting. */
export async function deliverPending(db: Database, send: Sender = sendEmail, now = Date.now(), configured = emailConfigured()) {
  if (!configured) return 0;
  const claimed = (await db
    .prepare(
      `UPDATE notifications SET status='sending', attempts=attempts+1, claimed_at=?
       WHERE id IN (
         SELECT id FROM notifications
         WHERE channel='email' AND (status='queued' OR (status='sending' AND claimed_at<?))
         ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED
       ) RETURNING id,recipient,subject,body,reply_to,attempts`,
    )
    .all(now, now - STALE_CLAIM)) as Pending[];
  let sent = 0;
  for (const n of claimed) {
    const result = await send({ to: n.recipient, subject: n.subject, text: n.body, replyTo: n.reply_to || undefined, idempotencyKey: `notification-${n.id}` });
    if (result.ok) {
      sent++;
      await db.prepare("UPDATE notifications SET status='sent', sent_at=?, last_error='' WHERE id=?").run(Date.now(), n.id);
    } else {
      const status = result.retry && n.attempts < MAX_ATTEMPTS ? 'queued' : 'failed';
      await db.prepare('UPDATE notifications SET status=?, last_error=? WHERE id=?').run(status, result.error.slice(0, 500), n.id);
    }
  }
  return sent;
}
