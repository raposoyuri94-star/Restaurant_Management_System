import { database } from '../../../../lib/db';
import { publicMenu } from '../../../../lib/menu';

export const dynamic = 'force-dynamic';
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  try {
    const menu = await publicMenu(database(), (await params).slug);
    return Response.json(menu ?? { error: 'Menu ainda não publicado.' }, { status: menu ? 200 : 404, headers });
  } catch {
    return Response.json({ error: 'Menu temporariamente indisponível.' }, { status: 503, headers });
  }
}
