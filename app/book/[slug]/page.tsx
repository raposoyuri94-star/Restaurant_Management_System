import { notFound } from 'next/navigation';
import { database } from '../../../lib/db';
import { getRestaurant } from '../../../lib/booking';
import { BookingFlow } from '../../ui/BookingFlow';
import { Credit } from '../../ui/Brand';
import { brandOf, brandVars, pageBackground } from '../../../lib/brand';

export const dynamic = 'force-dynamic';

export async function generateViewport({ params }: { params: Promise<{ slug: string }> }) {
  const r = await getRestaurant(database(), 'slug', (await params).slug);
  return { themeColor: r ? pageBackground(brandOf(r)) : '#f6f7fb' };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const r = await getRestaurant(database(), 'slug', (await params).slug);
  return { title: r ? `Reserve uma mesa no restaurante ${r.name}` : 'Reserva' };
}

export default async function Booking({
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
    <main className="booking themed" style={brandVars(brandOf(r)) as React.CSSProperties}>
      <section className="booking-card">
        <header className="booking-header">
          <p className="eyebrow">Reservar uma mesa</p>
          <h1>{r.name}</h1>
          {(r.address || r.phone) && <p className="subtle">{[r.address, r.phone].filter(Boolean).join(' · ')}</p>}
          {r.website && (
            <a className="text-link" href={r.website} target="_blank" rel="noreferrer">
              Visitar site
            </a>
          )}
        </header>
        <BookingFlow restaurant={r} query={query} surface="book" />
      </section>
      <Credit />
    </main>
  );
}
