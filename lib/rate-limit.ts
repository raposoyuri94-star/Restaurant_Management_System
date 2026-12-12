// Counts attempts per key in fixed windows, in this server's memory.
// Enough for one app instance (the Render setup); several instances would each keep their own counts.
type Bucket = { count: number; reset: number };
const buckets = new Map<string, Bucket>();

/** True when `key` has already used `max` attempts in the current window. Does not count an attempt. */
export function isLimited(key: string, max: number, now = Date.now()) {
  const bucket = buckets.get(key);
  return !!bucket && bucket.reset > now && bucket.count >= max;
}

/** Counts one attempt for `key`; returns true if that goes over `max` for the window. */
export function hit(key: string, max: number, windowMs: number, now = Date.now()) {
  if (buckets.size > 10_000) for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
  let bucket = buckets.get(key);
  if (!bucket || bucket.reset <= now) buckets.set(key, (bucket = { count: 0, reset: now + windowMs }));
  bucket.count++;
  return bucket.count > max;
}

export const clear = (key: string) => void buckets.delete(key);

/** Visitor's address as seen by the hosting proxy (the last X-Forwarded-For entry, which the client can't forge). */
export function clientAddress(forwardedFor: string | null, realIp: string | null) {
  const last = forwardedFor?.split(',').map((s) => s.trim()).filter(Boolean).pop();
  return last || realIp?.trim() || 'unknown';
}

export const MINUTE = 60_000;
