// Sends email through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
// Needs RESEND_API_KEY and EMAIL_FROM; without them nothing is sent and callers keep the email queued.

export type Email = { to: string; subject: string; text: string; replyTo?: string; idempotencyKey?: string };
export type SendResult = { ok: true } | { ok: false; error: string; retry: boolean };
export type Sender = (email: Email) => Promise<SendResult>;

export const emailConfigured = () => !!process.env.RESEND_API_KEY?.trim() && !!process.env.EMAIL_FROM?.trim();

export const sendEmail: Sender = async (email) => {
  if (!emailConfigured()) return { ok: false, error: 'Email não configurado (RESEND_API_KEY / EMAIL_FROM).', retry: true };
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
        'Content-Type': 'application/json',
        // Resend ignores a repeated request with the same key, so a retry never sends twice.
        ...(email.idempotencyKey ? { 'Idempotency-Key': email.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM!.trim(),
        to: [email.to],
        subject: email.subject,
        text: email.text,
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return { ok: true };
    const detail = await response.text().catch(() => '');
    // 4xx (except rate limits) means the email itself is wrong: retrying won't help.
    const retry = response.status === 429 || response.status >= 500;
    return { ok: false, error: `Resend ${response.status}: ${detail.slice(0, 300)}`, retry };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Falha de rede', retry: true };
  }
};

/** Public origin for links in emails. Never taken from request headers, which a client can set. */
export function appUrl() {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') throw new Error('Configure APP_URL to send links by email.');
  return 'http://localhost:3000';
}
