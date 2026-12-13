import { headers } from 'next/headers';
import { requireRestaurant } from '../../../lib/auth';
import { CopyButton, BookingButtonBuilder } from '../../ui/client';
import { brandOf } from '../../../lib/brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Formulário de reservas para o site' };

async function origin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export default async function Website({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  const brand = brandOf(r);
  const base = await origin();
  const pageUrl = `${base}/book/${r.slug}`;
  const embedUrl = `${base}/embed/${r.slug}`;
  const snippet = `<iframe src="${embedUrl}" title="Reserve uma mesa no restaurante ${r.name.replace(/"/g, '&quot;')}" style="width:100%;max-width:560px;height:720px;border:0;border-radius:12px" loading="lazy"></iframe>`;

  return (
    <main className="dashboard website-page">
      <header className="page-header">
        <div><p className="eyebrow">Ligar ao site</p><h1>Receba reservas no seu site</h1>
          <p className="subtle">Copie o código do botão e cole-o no seu site, onde quer que apareça. Só precisa de o fazer uma vez.</p></div>
      </header>
      {query.error && <p className="notice error" role="alert">{query.error}</p>}
      {query.saved === 'brand' && !query.error && <p className="notice success" role="status">Guardado. O botão no seu site já usa o novo estilo.</p>}

      <section className="panel">
        <h2>Botão de reservas</h2>
        <p className="subtle">Abre o formulário de reservas por cima do seu site. Funciona em WordPress, Wix, Squarespace e sites próprios.</p>
        <BookingButtonBuilder pageUrl={pageUrl} embedUrl={embedUrl} scriptUrl={`${base}/widget.js`} previewEmbedUrl={`/embed/${r.slug}`} saved={brand} key={JSON.stringify(brand)} />
      </section>

      <section className="panel">
        <h2>Link de reservas</h2>
        <p className="subtle">Para o Instagram, o WhatsApp, o Google ou um código QR no menu.</p>
        <div className="code-block inline">
          <code>{pageUrl}</code>
          <CopyButton text={pageUrl} label="Copiar link" />
        </div>
      </section>

      <details className="panel more-options">
        <summary>Mostrar o formulário dentro de uma página do site</summary>
        <p className="subtle">Em vez do botão, o formulário completo aparece directamente na página, por exemplo numa página «Reservas».</p>
        <div className="code-block">
          <pre><code>{snippet}</code></pre>
          <CopyButton text={snippet} label="Copiar código" />
        </div>
        <iframe className="embed-preview" src={`/embed/${r.slug}`} title={`Pré-visualização do formulário de reservas de ${r.name}`} loading="lazy" />
      </details>
    </main>
  );
}
