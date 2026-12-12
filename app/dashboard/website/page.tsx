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
    <main className="dashboard">
      <header className="page-header">
        <div><p className="eyebrow">Receba reservas em qualquer lugar</p><h1>Formulário de reservas para o site</h1></div>
      </header>
      {query.error && <p className="notice error" role="alert">{query.error}</p>}
      {query.saved === 'brand' && !query.error && <p className="notice success" role="status">Guardado. O botão, a página de reservas e o formulário já usam o novo estilo.</p>}

      <section className="panel">
        <div className="section-heading compact">
          <div><h2>1. Botão de reserva <span className="recommended">Recomendado</span></h2></div>
        </div>
        <p className="subtle">Um botão que abre o formulário de reservas por cima do seu site, sem os clientes saírem da página. Escolha o texto, a cor e o estilo, guarde, copie o código e cole-o onde quer o botão: no topo, no menu ou na página de contactos. Funciona em WordPress, Wix, Squarespace e sites próprios.</p>
        <BookingButtonBuilder pageUrl={pageUrl} embedUrl={embedUrl} scriptUrl={`${base}/widget.js`} previewEmbedUrl={`/embed/${r.slug}`} saved={brand} key={JSON.stringify(brand)} />
        {r.website && <p className="fine">O seu site: <a href={r.website} target="_blank" rel="noreferrer">{r.website}</a></p>}
      </section>

      <div className="split">
        <section className="panel">
          <h2>2. Ou mostre o formulário na página</h2>
          <p className="subtle">O formulário completo aparece directamente numa página do seu site, por exemplo na página de reservas.</p>
          <div className="code-block">
            <pre><code>{snippet}</code></pre>
            <CopyButton text={snippet} label="Copiar código" />
          </div>

          <h2 className="spaced">3. Ou partilhe o link de reservas</h2>
          <p className="subtle">Use-o no Instagram, no Perfil de Empresa do Google, no WhatsApp ou num código QR no menu.</p>
          <div className="code-block inline">
            <code>{pageUrl}</code>
            <CopyButton text={pageUrl} label="Copiar link" />
          </div>
          <p className="fine">As novas reservas aparecem imediatamente na página de serviço.</p>
        </section>

        <section className="panel preview">
          <h2>Pré-visualização</h2>
          <p className="subtle">O formulário, tal como aparece no seu site ou na janela do botão.</p>
          <iframe src={`/embed/${r.slug}`} title={`Pré-visualização do formulário de reservas de ${r.name}`} />
        </section>
      </div>
    </main>
  );
}
