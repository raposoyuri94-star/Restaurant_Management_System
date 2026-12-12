import { database } from '../../../lib/db';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    const version = await database().prepare('SELECT 1 FROM schema_migrations WHERE name=?').get('003_email_and_password_reset.sql');
    if (!version) throw new Error('Schema is not ready.');
    return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
