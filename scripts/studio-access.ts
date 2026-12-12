import { createHash, randomBytes } from 'node:crypto';
import { hash, verify, type Database } from '../lib/db.ts';
import { isPlatformOwner, platformOwnerEmail } from '../lib/platform-owner.ts';

export const STUDIO_COOKIE = 'nexzo_studio';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const dummyPassword = hash(randomBytes(32).toString('hex'));
type Session = { email: string; fingerprint: string; expires: number; touched: number };
export class StudioAccess {
  private db: Database;
  private owner: string | undefined;
  private sessions = new Map<string, Session>();
  private failures = 0;
  private blockedUntil = 0;
  private setup?: { digest: string; expires: number };
  constructor(db: Database, owner = platformOwnerEmail()) {
    this.db = db;
    this.owner = owner;
  }
  private cookieToken(cookie = '') {
    return (
      cookie
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(STUDIO_COOKIE + '='))
        ?.slice(STUDIO_COOKIE.length + 1) ?? ''
    );
  }
  isBlocked(now = Date.now()) {
    return this.blockedUntil > now;
  }
  retryAfter(now = Date.now()) {
    return Math.max(1, Math.ceil((this.blockedUntil - now) / 1000));
  }
  private failed(now: number) {
    this.failures++;
    if (this.failures >= 5) {
      this.blockedUntil = now + 15 * 60_000;
      this.failures = 0;
    }
  }
  async login(email: string, password: string, now = Date.now()) {
    if (this.isBlocked(now)) return undefined;
    const row = this.owner ? await this.db.prepare('SELECT password FROM admins WHERE lower(email)=?').get(this.owner) : undefined;
    let valid = false;
    try {
      valid = password.length >= 12 && password.length <= 128 && verify(password, String(row?.password ?? dummyPassword));
    } catch {}
    if (!valid || !isPlatformOwner(email, this.owner) || !row) {
      this.failed(now);
      return undefined;
    }
    this.failures = 0;
    const token = randomBytes(32).toString('hex');
    // A fresh login replaces the previous viewer session.
    this.sessions.clear();
    this.sessions.set(digest(token), {
      email: this.owner!,
      fingerprint: digest(String(row.password)),
      expires: now + 30 * 60_000,
      touched: now,
    });
    return token;
  }
  async authenticated(cookie?: string, now = Date.now()) {
    const token = this.cookieToken(cookie);
    if (!/^[a-f0-9]{64}$/.test(token)) return false;
    const key = digest(token);
    const session = this.sessions.get(key);
    if (!session) return false;
    if (session.expires <= now || session.touched + 10 * 60_000 <= now || !isPlatformOwner(session.email, this.owner)) {
      this.sessions.delete(key);
      return false;
    }
    const row = await this.db.prepare('SELECT password FROM admins WHERE lower(email)=?').get(session.email);
    if (!row || digest(String(row.password)) !== session.fingerprint) {
      this.sessions.delete(key);
      return false;
    }
    session.touched = now;
    return true;
  }
  logout(cookie?: string) {
    this.sessions.delete(digest(this.cookieToken(cookie)));
  }
  async prepareSetup(now = Date.now()) {
    if (!this.owner || (await this.db.prepare('SELECT 1 FROM admins WHERE lower(email)=?').get(this.owner))) return undefined;
    const key = randomBytes(32).toString('hex');
    this.setup = { digest: digest(key), expires: now + 15 * 60_000 };
    return key;
  }
  canSetup(key: string, now = Date.now()) {
    return !!this.setup && this.setup.expires > now && /^[a-f0-9]{64}$/.test(key) && digest(key) === this.setup.digest;
  }
  async createOwner(key: string, password: string, now = Date.now()) {
    if (!this.owner || !this.canSetup(key, now) || password.length < 12 || password.length > 128) return false;
    const created = await this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(724819303)');
      if (await tx.prepare('SELECT 1 FROM admins WHERE lower(email)=?').get(this.owner)) return false;
      await tx.prepare('INSERT INTO admins(email,password,created_at) VALUES(?,?,?)').run(this.owner, hash(password), now);
      return true;
    });
    this.setup = undefined;
    return created;
  }
}
