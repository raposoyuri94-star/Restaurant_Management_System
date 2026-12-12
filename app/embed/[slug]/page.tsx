import { notFound } from 'next/navigation';
import { database } from '../../../lib/db';
import { getRestaurant } from '../../../lib/booking';
import { BookingFlow } from '../../ui/BookingFlow';
import { brandOf, brandVars, cardBackground } from '../../../lib/brand';

export const dynamic = 'force-dynamic';
export async function generateViewport({ params }: { params: Promise<{ slug: string }> }) {
  const r = await getRestaurant(database(), 'slug', (await params).slug);
  return { themeColor: r ? cardBackground(brandOf(r)) : '#ffffff' };
}
export const metadata = { title: 'Reservar uma mesa', robots: { index: false } };

/** Compact booking form for restaurants to place on their own website in an <iframe>. */
export default async function Embed({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const r = await getRestaurant(database(), 'slug', slug);
  if (!r) notFound();
  return (
    <main className="embed themed" style={brandVars(brandOf(r)) as React.CSSProperties}>
      <h1>Reserve uma mesa no restaurante {r.name}</h1>
      <BookingFlow restaurant={r} query={query} surface="embed" />
      <p className="credit small">
        <svg viewBox="3 6 26 21" aria-hidden="true">
          <path d="M3 6h7l12 16V6h7v21h-7L10 11v16H3Z" fill="currentColor" />
        </svg>
        Reservas por Nexzo
      </p>
    </main>
  );
}
