import { headers } from 'next/headers';
import { requireRestaurant } from '../../../lib/auth';
import { CopyButton } from '../../ui/client';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Website booking form' };

async function origin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export default async function Website() {
  const r = await requireRestaurant();
  const base = await origin();
  const pageUrl = `${base}/book/${r.slug}`;
  const embedUrl = `${base}/embed/${r.slug}`;
  const snippet = `<iframe src="${embedUrl}" title="Book a table at ${r.name.replace(/"/g, '&quot;')}" style="width:100%;max-width:560px;height:720px;border:0;border-radius:12px" loading="lazy"></iframe>`;

  return (
    <main className="dashboard">
      <header className="page-header">
        <div><p className="eyebrow">Take bookings everywhere</p><h1>Website booking form</h1></div>
      </header>

      <div className="split">
        <section className="panel">
          <h2>1. Add the form to your website</h2>
          <p className="subtle">Paste this code where the form should appear, for example on your Reservations or Contact page. It works with WordPress, Wix, Squarespace and hand-built sites.</p>
          <div className="code-block">
            <pre><code>{snippet}</code></pre>
            <CopyButton text={snippet} label="Copy code" />
          </div>
          {r.website && <p className="fine">Your website: <a href={r.website} target="_blank" rel="noreferrer">{r.website}</a></p>}

          <h2 className="spaced">2. Or share your booking link</h2>
          <p className="subtle">Use it on Instagram, Google Business Profile, WhatsApp or a QR code on your menu.</p>
          <div className="code-block inline">
            <code>{pageUrl}</code>
            <CopyButton text={pageUrl} label="Copy link" />
          </div>
          <p className="fine">New bookings appear on your Service page straight away.</p>
        </section>

        <section className="panel preview">
          <h2>Preview</h2>
          <p className="subtle">This is what guests see on your website.</p>
          <iframe src={`/embed/${r.slug}`} title={`Booking form preview for ${r.name}`} />
        </section>
      </div>
    </main>
  );
}
