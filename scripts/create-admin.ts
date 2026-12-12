// Creates or resets a platform admin: npm run admin:create -- you@nexzo.agency "a-long-password"
import { connect, hash } from '../lib/db.ts';
import nextEnv from '@next/env';
import { isPlatformOwner } from '../lib/platform-owner.ts';
nextEnv.loadEnvConfig(process.cwd());

const [email = '', password = ''] = process.argv.slice(2);
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) {
  console.error('Usage: npm run admin:create -- <email> <password (12–128 characters)>');
  process.exit(1);
}
if (!isPlatformOwner(email)) throw new Error('Set PLATFORM_OWNER_EMAIL to your owner email. Only that account may be a platform administrator.');
const db = connect();
await db
  .prepare('INSERT INTO admins(email,password,created_at) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET password=excluded.password')
  .run(email.toLowerCase(), hash(password), Date.now());
await db.prepare('DELETE FROM admin_sessions WHERE admin_id=(SELECT id FROM admins WHERE email=?)').run(email.toLowerCase());
console.log(`Platform admin ready: ${email.toLowerCase()} — sign in at /admin/login`);
await db.close();
