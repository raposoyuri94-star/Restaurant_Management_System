import { database } from '../../../../lib/db';
import { getRestaurant } from '../../../../lib/booking';
import { brandOf, widgetConfig } from '../../../../lib/brand';

// Read by widget.js on restaurants' own websites, so any origin may fetch it. Public styling data only.
const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=60' };

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await getRestaurant(database(), 'slug', slug);
  if (!r) return Response.json({ error: 'not found' }, { status: 404, headers });
  return Response.json(widgetConfig(brandOf(r)), { headers });
}
