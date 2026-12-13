// Production entry point for cPanel / CloudLinux Passenger.
// .cjs is intentional: Passenger loads this file with CommonJS require().
'use strict';

const { createServer } = require('node:http');
const { existsSync } = require('node:fs');
const path = require('node:path');

process.env.NODE_ENV = 'production';
process.chdir(__dirname);
require('@next/env').loadEnvConfig(__dirname, false);

const passenger = typeof PhusionPassenger !== 'undefined' ? PhusionPassenger : undefined;
if (passenger) passenger.configure({ autoInstall: false });

async function start() {
  if (!existsSync(path.join(__dirname, '.next', 'BUILD_ID'))) {
    throw new Error('Production build missing. Run npm run build in the application directory, then restart the app.');
  }
  for (const name of ['DATABASE_URL', 'APP_URL', 'PLATFORM_OWNER_EMAIL']) {
    if (!process.env[name]?.trim()) throw new Error(`Configure ${name} in cPanel before starting the app.`);
  }

  const port = Number(process.env.PORT || 3000);
  if (!passenger && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error('PORT must be a valid TCP port.');
  const host = process.env.NEXZO_HOST || '0.0.0.0';
  let handle;
  const server = createServer((request, response) => {
    Promise.resolve(handle(request, response)).catch(() => {
      console.error('Request failed. Check application and database availability.');
      if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Não foi possível processar o pedido.');
    });
  });
  const app = require('next')({ dev: false, dir: __dirname, httpServer: server });
  await app.prepare();
  handle = app.getRequestHandler();

  server.on('error', error => {
    console.error(`Server failed to listen (${error.code || 'unknown error'}).`);
    process.exit(1);
  });
  if (passenger) server.listen('passenger', () => console.log('Nexzo production app ready through Passenger.'));
  else server.listen(port, host, () => console.log(`Nexzo production app ready on port ${port}.`));
}

start().catch(error => {
  console.error(error.message);
  process.exit(1);
});
