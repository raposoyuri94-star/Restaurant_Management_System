import { createServer } from 'node:http';
import nextEnv from '@next/env';
import { connect } from '../lib/db.ts';
import { mkdirSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import { platformOwnerEmail } from '../lib/platform-owner.ts';
import { StudioAccess, STUDIO_COOKIE } from './studio-access.ts';

nextEnv.loadEnvConfig(process.cwd());
const connection = new URL(process.env.DATABASE_URL ?? '');
if (!['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname))
  throw new Error('The local database viewer only supports a local PostgreSQL connection.');
const db = connect();
const port = Number(process.env.DATABASE_VIEWER_PORT ?? 5555);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local viewer port.');
const access = new StudioAccess(db);
const setupKey = await access.prepareSetup();
const setupFile = path.join(process.cwd(), 'data', port === 5555 ? 'database-owner-setup.txt' : `database-owner-setup-${port}.txt`);
if (setupKey) {
  mkdirSync(path.dirname(setupFile), { recursive: true });
  writeFileSync(setupFile, `http://127.0.0.1:${port}/setup?key=${setupKey}\n`, { mode: 0o600 });
  console.log('Owner password setup required. Open the private link in data/database-owner-setup.txt (valid for 15 minutes).');
} else if (existsSync(setupFile)) unlinkSync(setupFile);
const tables = [
  'restaurants',
  'tables',
  'reservations',
  'opening_hours',
  'subscriptions',
  'table_blocks',
  'notifications',
  'activity',
  'admins',
  'sessions',
  'admin_sessions',
  'schema_migrations',
];
const secret = new Set(['password', 'token']);
const escape = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  );
const loginPage = (error = '', key?: string) =>
  `<!doctype html><html lang="pt-MZ"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Acesso do proprietário · Nexzo</title><style>body{font:16px/1.5 system-ui,sans-serif;background:#f5f7fb;color:#202127;margin:0;padding:24px}main{max-width:420px;margin:8vh auto;background:white;border:1px solid #dfe4ef;border-radius:12px;padding:32px}h1{font-size:25px}p{color:#657085}form,label{display:grid;gap:10px}form{gap:18px}input,button{font:inherit;padding:12px;border:1px solid #cbd3df;border-radius:6px;min-width:0}button{background:#3358ff;color:white;cursor:pointer}.error{background:#fdecef;color:#a2253b;padding:12px}small{color:#657085}input:focus-visible,button:focus-visible{outline:3px solid #bdc9ff;outline-offset:2px}</style></head><body><main><h1>${key ? 'Crie a sua palavra-passe' : 'Acesso do proprietário'}</h1><p>${key ? `Conta autorizada: ${escape(platformOwnerEmail())}` : 'Entre com a sua conta de proprietário para consultar a base de dados.'}</p>${error ? `<p class="error" role="alert">${escape(error)}</p>` : ''}<form method="post" action="${key ? '/setup' : '/login'}">${key ? `<input type="hidden" name="key" value="${escape(key)}">` : '<label>Email<input name="email" type="email" autocomplete="username" maxlength="254" required></label>'}<label>Palavra-passe<input name="password" type="password" autocomplete="${key ? 'new-password' : 'current-password'}" minlength="12" maxlength="128" required></label>${key ? '<label>Confirmar palavra-passe<input name="confirm" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label>' : ''}<button>${key ? 'Criar acesso privado' : 'Entrar'}</button></form><p><small>Apenas neste computador. Palavras-passe e tokens não são mostrados. A sessão termina após 10 minutos sem actividade ou, no máximo, 30 minutos.</small></p></main></body></html>`;
async function readForm(request: IncomingMessage) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > 4096) throw new Error('Form too large');
  }
  return new URLSearchParams(body);
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  // same-origin, not no-referrer: with no-referrer, browsers send "Origin: null" on form posts.
  response.setHeader('Referrer-Policy', 'same-origin');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (request.headers.host !== `127.0.0.1:${port}` && request.headers.host !== `localhost:${port}`) {
    response.writeHead(403);
    response.end('Local access only.');
    return;
  }
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);
  if (!platformOwnerEmail()) {
    response.writeHead(503);
    response.end('Configure PLATFORM_OWNER_EMAIL antes de abrir a base de dados.');
    return;
  }
  if (request.method === 'POST') {
    // Forms must come from this viewer's own pages.
    const sameOrigin = request.headers.origin === `http://${request.headers.host}` || request.headers['sec-fetch-site'] === 'same-origin';
    if (
      !sameOrigin ||
      !request.headers['content-type']?.startsWith('application/x-www-form-urlencoded')
    ) {
      response.writeHead(403);
      response.end('Pedido não autorizado.');
      return;
    }
    if (url.pathname === '/logout') {
      access.logout(request.headers.cookie);
      response.setHeader('Set-Cookie', `${STUDIO_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
      response.writeHead(303, { Location: '/login' });
      response.end();
      return;
    }
    if (url.pathname !== '/login' && url.pathname !== '/setup') {
      response.writeHead(405);
      response.end('Apenas leitura.');
      return;
    }
    if (access.isBlocked()) {
      response.writeHead(429, { 'Retry-After': String(access.retryAfter()) });
      response.end(loginPage('Demasiadas tentativas. Aguarde 15 minutos.'));
      return;
    }
    try {
      const form = await readForm(request);
      const password = form.get('password') ?? '';
      let email = form.get('email') ?? '';
      if (url.pathname === '/setup') {
        const key = form.get('key') ?? '';
        if (!access.canSetup(key)) {
          response.writeHead(403);
          response.end('Link de configuração inválido ou expirado.');
          return;
        }
        if (password !== form.get('confirm') || password.length < 12 || password.length > 128) {
          response.writeHead(400);
          response.end(loginPage('Use 12 a 128 caracteres e confirme a mesma palavra-passe.', key));
          return;
        }
        if (!(await access.createOwner(key, password))) {
          response.writeHead(403);
          response.end('Configuração já concluída. Entre com a sua conta.');
          return;
        }
        email = platformOwnerEmail()!;
        if (existsSync(setupFile)) unlinkSync(setupFile);
      }
      const token = await access.login(email, password);
      if (!token) {
        response.writeHead(401);
        response.end(loginPage('Email ou palavra-passe incorrectos.'));
        return;
      }
      response.setHeader('Set-Cookie', `${STUDIO_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800`);
      response.writeHead(303, { Location: '/' });
      response.end();
      return;
    } catch {
      response.writeHead(400);
      response.end(loginPage('Não foi possível entrar. Verifique os dados e a ligação à base.'));
      return;
    }
  }
  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET, POST' });
    response.end('Read-only viewer.');
    return;
  }
  if (url.pathname === '/setup') {
    const key = url.searchParams.get('key') ?? '';
    if (!access.canSetup(key)) {
      response.writeHead(403);
      response.end('Link de configuração inválido ou expirado.');
      return;
    }
    response.end(loginPage('', key));
    return;
  }
  if (url.pathname === '/login') {
    response.end(loginPage());
    return;
  }
  if (url.pathname !== '/') {
    response.writeHead(404);
    response.end('Not found.');
    return;
  }
  try {
    if (!(await access.authenticated(request.headers.cookie))) {
      response.writeHead(303, { Location: '/login' });
      response.end();
      return;
    }
  } catch {
    response.writeHead(503);
    response.end('Base de dados indisponível.');
    return;
  }
  const table = url.searchParams.get('table') ?? 'restaurants';
  if (!tables.includes(table)) {
    response.writeHead(400);
    response.end('Unknown table.');
    return;
  }
  const rawPage = Number(url.searchParams.get('page') ?? 1);
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 100000 ? rawPage : 1;
  try {
    const result = await db.transaction(async (tx) => {
      await tx.exec('SET TRANSACTION READ ONLY');
      const counts: Record<string, number> = {};
      for (const name of tables) counts[name] = Number((await tx.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get())!.n);
      const columns = (
        await tx
          .prepare(
            'SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? ORDER BY ordinal_position',
          )
          .all(table)
      ).map((row) => String(row.column_name));
      const visible = columns.filter((column) => !secret.has(column));
      const order = columns.includes('id')
        ? 'id'
        : columns.includes('restaurant_id')
          ? 'restaurant_id'
          : columns.includes('name')
            ? 'name'
            : 'expires';
      const rows = await tx
        .prepare(`SELECT ${visible.map((column) => `"${column}"`).join(',')} FROM ${table} ORDER BY "${order}" LIMIT ? OFFSET ?`)
        .all(50, (page - 1) * 50);
      return { counts, columns, rows };
    });
    const nav =
      `<form method="post" action="/logout"><button class="button" style="margin-bottom:18px">Terminar sessão</button></form>` +
      tables
        .map(
          (name) =>
            `<a href="/?table=${name}" ${name === table ? 'aria-current="page"' : ''}><span>${name}</span><small>${result.counts[name]}</small></a>`,
        )
        .join('');
    const head = result.columns.map((column) => `<th>${escape(column)}</th>`).join('');
    const rows = result.rows
      .map(
        (row) =>
          `<tr>${result.columns.map((column) => `<td>${secret.has(column) ? '<span class="muted">oculto</span>' : row[column] === null ? '<span class="muted">NULL</span>' : escape(row[column])}</td>`).join('')}</tr>`,
      )
      .join('');
    response.end(`<!doctype html><html lang="pt-MZ"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PostgreSQL · Nexzo</title><style>
      *{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,sans-serif;background:#f5f7fb;color:#202127;display:grid;grid-template-columns:240px minmax(0,1fr);min-height:100vh}aside{padding:28px 16px;background:#171d2c;color:white}aside h2{margin:0 10px 4px;font-size:20px}aside p{margin:0 10px 24px;color:#bbc4d9;font-size:12px}nav{display:grid;gap:4px}nav a{display:flex;justify-content:space-between;gap:8px;padding:10px;color:#cbd4e5;text-decoration:none;border-radius:6px}nav a[aria-current]{background:#3358ff;color:white}nav small{font-size:12px}main{padding:36px;min-width:0}header{display:flex;align-items:start;justify-content:space-between;gap:20px}h1{font-size:30px;margin:0}p{color:#657085}.badge{background:#e3f3ec;color:#19654b;padding:7px 12px;border-radius:20px;font-size:12px;white-space:nowrap}.sheet{margin-top:24px;border:1px solid #dfe4ef;border-radius:10px;background:white;overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:12px 16px;border-bottom:1px solid #e8ebf2;white-space:nowrap;max-width:440px;overflow:hidden;text-overflow:ellipsis}th{background:#eef2f9;font-weight:600}td{font-family:ui-monospace,monospace}.empty{padding:60px 24px;text-align:center}.empty strong{font-size:18px}.muted{color:#929aab}.pager{display:flex;align-items:center;gap:18px;margin-top:20px}a{color:#3358ff;text-underline-offset:4px}.button{background:white;border:1px solid #dfe4ef;border-radius:6px;padding:10px 16px;text-decoration:none}a:focus-visible{outline:3px solid #d5a837;outline-offset:3px}@media(max-width:700px){body{display:block}aside{padding:16px}aside h2{font-size:18px}aside p{margin-bottom:12px}nav{display:flex;overflow:auto}nav a{flex-shrink:0;gap:14px}main{padding:22px 16px}header{flex-wrap:wrap}h1{font-size:25px}}
    </style></head><body><aside><h2>Nexzo · PostgreSQL</h2><p>Base local: ${escape(connection.pathname.slice(1))}</p><nav aria-label="Tabelas da base de dados">${nav}</nav></aside><main><header><div><h1>${escape(table)}</h1><p>${result.counts[table]} registos · ${result.columns.length} colunas</p></div><span class="badge">Apenas leitura</span></header><a class="button" href="/?table=${table}&amp;page=${page}">Actualizar</a><div class="sheet"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>${result.rows.length ? '' : '<div class="empty"><strong>Esta tabela está vazia.</strong><p>Os novos registos aparecerão aqui quando utilizar a aplicação.</p></div>'}</div><div class="pager">${page > 1 ? `<a href="/?table=${table}&amp;page=${page - 1}">Anterior</a>` : ''}<span>Página ${page}</span>${page * 50 < result.counts[table] ? `<a href="/?table=${table}&amp;page=${page + 1}">Seguinte</a>` : ''}</div><p>Palavras-passe e tokens estão ocultos. Esta vista não permite alterar ou apagar dados.</p></main></body></html>`);
  } catch {
    response.writeHead(503);
    response.end('Não foi possível abrir a base de dados. Verifique se npm run db:local está em execução.');
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Database viewer: http://127.0.0.1:${port}`));
