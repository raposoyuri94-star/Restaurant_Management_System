import { notFound } from 'next/navigation';
import { database } from '../../../lib/db';
import { getRestaurant } from '../../../lib/booking';
import { BookingFlow } from '../../ui/BookingFlow';
import { Credit } from '../../ui/Brand';

export const dynamic = 'force-dynamic';
export const viewport = { themeColor: '#f6f7fb' };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const r = getRestaurant(database(), 'slug', (await params).slug);
  return { title: r ? `Book a table at ${r.name}` : 'Booking' };
}

export default async function Booking({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug } = await params;
  const query = await searchParams;
  const r = getRestaurant(database(), 'slug', slug);
  if (!r) notFound();
  return (
    <main className="booking">
      <section className="booking-card">
        <header className="booking-header">
          <p className="eyebrow">Book a table</p>
          <h1>{r.name}</h1>
          {(r.address || r.phone) && <p className="subtle">{[r.address, r.phone].filter(Boolean).join(' · ')}</p>}
          {r.website && <a className="text-link" href={r.website} target="_blank" rel="noreferrer">Visit website</a>}
        </header>
        <BookingFlow restaurant={r} query={query} surface="book" />
      </section>
      <Credit />
    </main>
  );
}
