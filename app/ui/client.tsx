'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import Script from 'next/script';
import { saveBrandAction } from '../actions';
import { BACKGROUNDS, BRAND_DEFAULTS, CORNERS, FONTS, buttonCss, type Brand } from '../../lib/brand';

export function NavLink({ href, children, exact = false }: { href: string; children: React.ReactNode; exact?: boolean }) {
  const path = usePathname();
  const active = exact ? path === href : path === href || path.startsWith(href + '/');
  return <Link href={href} className={active ? 'selected' : undefined} aria-current={active ? 'page' : undefined}>{children}</Link>;
}

export function CopyButton({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="secondary small" onClick={async () => {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }}>
      <span aria-live="polite">{copied ? 'Copiado' : label}</span>
    </button>
  );
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** "a:b;c-d:e" -> { a: 'b', cD: 'e' } so the preview uses exactly the style that is pasted on the site. */
const styleObject = (css: string) => Object.fromEntries(css.split(';').filter(Boolean).map(rule => {
  const at = rule.indexOf(':');
  return [rule.slice(0, at).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), rule.slice(at + 1)];
})) as React.CSSProperties;

/**
 * Lets the owner style the booking button and booking page, preview it and copy the code.
 * The pasted button carries data-nexzo-auto, so later changes saved here reach the website by themselves.
 */
export function BookingButtonBuilder({ pageUrl, embedUrl, scriptUrl, previewEmbedUrl, saved }: { pageUrl: string; embedUrl: string; scriptUrl: string; previewEmbedUrl: string; saved: Brand }) {
  const [brand, setBrand] = useState<Brand>(saved);
  const [colorText, setColorText] = useState(saved.color);
  const set = <K extends keyof Brand>(key: K, value: Brand[K]) => setBrand(b => ({ ...b, [key]: value }));
  const preview: Brand = { ...brand, label: brand.label.trim() || BRAND_DEFAULTS.label };
  const dirty = (Object.keys(saved) as (keyof Brand)[]).some(k => saved[k] !== brand[k]);
  const snippet = `<a href="${pageUrl}" data-nexzo-booking="${embedUrl}" data-nexzo-auto style="${buttonCss(saved)}">${escapeHtml(saved.label)}</a>\n<script src="${scriptUrl}" defer></script>`;
  return (
    <form action={saveBrandAction} className="button-builder">
      <Script src="/widget.js" strategy="afterInteractive" />
      <div className="form-row">
        <label>Texto do botão<input name="label" value={brand.label} maxLength={40} required onChange={e => set('label', e.target.value)} /></label>
        <label>Cor
          <span className="color-field">
            <input type="color" value={brand.color} onChange={e => { set('color', e.target.value); setColorText(e.target.value); }} aria-label="Escolher cor" />
            <input name="color" value={colorText} maxLength={7} required pattern="#[0-9a-fA-F]{6}" spellCheck={false} aria-label="Código da cor"
              onChange={e => { setColorText(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) set('color', e.target.value.toLowerCase()); }} />
          </span>
        </label>
      </div>
      <div className="form-row three">
        <label>Tipo de letra
          <select name="font" value={brand.font} onChange={e => set('font', e.target.value as Brand['font'])}>
            {Object.entries(FONTS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label>Cantos
          <select name="corners" value={brand.corners} onChange={e => set('corners', e.target.value as Brand['corners'])}>
            {Object.entries(CORNERS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label>Fundo da página de reservas
          <select name="background" value={brand.background} onChange={e => set('background', e.target.value as Brand['background'])}>
            {Object.entries(BACKGROUNDS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
      </div>
      <p className="hint">A cor, os cantos e o tipo de letra também mudam a página de reservas, o formulário e a janela que o botão abre, para combinarem com o seu site. «Igual ao meu site» usa o tipo de letra do seu site no botão.</p>
      <div className={`button-preview bg-${brand.background}`}>
        <span className="hint">Pré-visualização. Toque para experimentar.</span>
        <a href={pageUrl} data-nexzo-booking={previewEmbedUrl} style={styleObject(buttonCss(preview))}>{preview.label}</a>
      </div>
      <div className="builder-actions">
        <button type="submit">Guardar</button>
        {dirty && <span className="hint" role="status">Alterações por guardar. Guarde para actualizar o botão e a página de reservas.</span>}
      </div>
      <div className="code-block">
        <pre><code>{snippet}</code></pre>
        <CopyButton text={snippet} label="Copiar código do botão" />
      </div>
      <p className="fine">Só precisa de colar o código uma vez. Quando guardar alterações aqui, o botão no seu site actualiza-se sozinho.</p>
    </form>
  );
}
