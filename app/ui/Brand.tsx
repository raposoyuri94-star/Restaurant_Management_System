import Link from 'next/link';

/** The Nexzo agency wordmark (same mark as the agency site), with the product name beside it. */
export function Brand({ href = '/', product = 'Reservas', className = '' }: { href?: string; product?: string | null; className?: string }) {
  return (
    <Link className={`brand ${className}`} href={href} aria-label={`Nexzo ${product ?? ''}, início`.trim()}>
      <span className="brand-wordmark" aria-hidden="true">
        <svg viewBox="3 6 26 21"><path d="M3 6h7l12 16V6h7v21h-7L10 11v16H3Z" fill="currentColor" /></svg>
        <span>exzo<span className="brand-period">.</span></span>
      </span>
      {product && <span className="brand-product">{product}</span>}
    </Link>
  );
}

export function Credit() {
  return (
    <p className="credit">
      <svg viewBox="3 6 26 21" aria-hidden="true"><path d="M3 6h7l12 16V6h7v21h-7L10 11v16H3Z" fill="currentColor" /></svg>
      Um produto da <a href="https://www.instagram.com/nexzo_agency/" target="_blank" rel="noreferrer">Nexzo agency</a>
    </p>
  );
}

export function Notices({ query, saved = 'Alterações guardadas.' }: { query: Record<string, string | undefined>; saved?: string }) {
  return (
    <>
      {query.error && <p role="alert" className="notice error">{query.error}</p>}
      {query.saved && !query.error && <p role="status" className="notice success">{saved}</p>}
    </>
  );
}
