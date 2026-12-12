import { headers } from 'next/headers';
import { requireRestaurant } from '../../../lib/auth';
import { CopyButton } from '../../ui/client';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Formulário de reservas para o site' };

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
  const snippet = `<iframe src="${embedUrl}" title="Reserve uma mesa no restaurante ${r.name.replace(/"/g, '&quot;')}" style="width:100%;max-width:560px;height:720px;border:0;border-radius:12px" loading="lazy"></iframe>`;

  return (
    <main className="dashboard">
      <header className="page-header">
        <div><p className="eyebrow">Receba reservas em qualquer lugar</p><h1>Formulário de reservas para o site</h1></div>
      </header>

      <div className="split">
        <section className="panel">
          <h2>1. Adicione o formulário ao seu site</h2>
          <p className="subtle">Cole este código onde pretende mostrar o formulário, por exemplo na página de reservas ou de contactos. Funciona em WordPress, Wix, Squarespace e sites próprios.</p>
          <div className="code-block">
            <pre><code>{snippet}</code></pre>
            <CopyButton text={snippet} label="Copiar código" />
          </div>
          {r.website && <p className="fine">O seu site: <a href={r.website} target="_blank" rel="noreferrer">{r.website}</a></p>}

          <h2 className="spaced">2. Ou partilhe o link de reservas</h2>
          <p className="subtle">Use-o no Instagram, no Perfil de Empresa do Google, no WhatsApp ou num código QR no menu.</p>
          <div className="code-block inline">
            <code>{pageUrl}</code>
            <CopyButton text={pageUrl} label="Copiar link" />
          </div>
          <p className="fine">As novas reservas aparecem imediatamente na página de serviço.</p>
        </section>

        <section className="panel preview">
          <h2>Pré-visualização</h2>
          <p className="subtle">É isto que os clientes vêem no seu site.</p>
          <iframe src={`/embed/${r.slug}`} title={`Pré-visualização do formulário de reservas de ${r.name}`} />
        </section>
      </div>
    </main>
  );
}
