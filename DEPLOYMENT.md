# Deploy Nexzo with PostgreSQL

The application now requires PostgreSQL and `DATABASE_URL`. SQLite is only used by the one-time importer. No production credentials belong in Git.

## Local development (Windows, macOS or Linux)

Requires Node.js 24.13+ and npm.

```sh
npm ci
npm run db:local
```

Keep this terminal open. It starts PostgreSQL bound to `127.0.0.1`, stores its development data under `data/postgres-local`, and creates `.env.local` only if that file does not already exist. Data and credentials are ignored by Git. If port 5432 is occupied, use your existing PostgreSQL or change `port` in `data/postgres-local/connection.json` before restarting.

In a second terminal:

```sh
npm run db:migrate
npm run dev
```

Alternatively, copy `.env.example` to `.env.local` and set `DATABASE_URL` to an existing PostgreSQL database. Keep the SSL/TLS settings supplied by the provider. Do not disable certificate validation.

## Transfer existing SQLite data once

1. Stop the old application, development server and any public tunnel accepting bookings. This prevents new bookings being written to SQLite after the transfer snapshot.
2. Take a SQLite-aware backup. Do not commit the database or the backup to Git.
3. Set `DATABASE_URL` in `.env.local` to the intended, **empty** PostgreSQL database.
4. Run:

```sh
npm run db:import-sqlite -- data/gather.sqlite
```

The command applies migrations, reads SQLite in a read-only transaction, imports records inside one PostgreSQL transaction, verifies row counts, and advances ID sequences. It refuses a destination containing application data. A failure rolls back the imported records. The source is never updated or deleted.

Restaurant accounts, password hashes, reservations, opening hours, plans, branding, table blocks, notifications, admin accounts and activity are preserved. Old sessions are deliberately excluded: owners and admins sign in again. Missing columns from earlier SQLite versions receive PostgreSQL defaults. Source records violating tenant or data constraints stop the import.

Verify restaurant and reservation counts, log in with an existing account, and test a booking before switching your website links. Keep the original SQLite backup until you have verified the deployment. If PostgreSQL has already accepted new bookings, do not switch back to SQLite without reconciling those bookings.

## Free online testing: Neon + Render

The website on GitHub Pages can stay where it is. The Next.js app runs separately and connects to managed PostgreSQL.

1. Create an empty PostgreSQL project in Neon and keep its connection URL private. Prefer the provider's pooled endpoint for app traffic and a direct endpoint for migrations/imports when recommended by the provider.
2. Import your SQLite data from your computer into that empty database using the procedure above. For a fresh demo, run `npm run db:migrate` instead.
3. Connect Render to the GitHub repository and select `main`. Use **New → Blueprint** to load `render.yaml`, or create a **Node Web Service** manually.
4. Configure:

| Setting | Value |
| --- | --- |
| Node version | `24.13.0` |
| Build command | `npm ci && npm run build` |
| Start command | `npm run db:migrate && npm start -- --hostname 0.0.0.0` |
| Health path | `/api/health` |
| `DATABASE_URL` | Provider's PostgreSQL connection URL, including its TLS settings |
| `APP_URL` | Actual public HTTPS origin, e.g. `https://your-service.onrender.com` |
| `TZ` | `Africa/Maputo` for the current Mozambique-only setup |
| `PLATFORM_OWNER_EMAIL` | Your owner email. Only this account can access platform administration. |
| `RESEND_API_KEY` | API key from Resend (see *Email* below). |
| `EMAIL_FROM` | Sender on your verified domain, e.g. `Nexzo Reservas <reservas@nexzo.co.mz>` |

5. Deploy, set `APP_URL` to the assigned address, then redeploy if needed. The app starts only after migrations succeed. Next.js reads the hosting provider's `PORT` automatically.
6. Create a platform admin, if needed, from your computer using the same remote `DATABASE_URL`:

```sh
npm run admin:create -- you@example.com "a-unique-long-password"
```

Use the exact email configured in `PLATFORM_OWNER_EMAIL`. Administration is disabled when that setting is absent; other admin records or old sessions do not grant access.

7. Sign in, check the restaurant setup, then copy the button or iframe code from **Ligar ao site** into the Bean website. Remove the temporary `trycloudflare.com` links.
8. Make a test reservation from the website. Confirm it in the dashboard, restart/redeploy the app, and confirm it is still saved.

Free hosting has limits: Render sleeps while idle and can take time to wake. Monitor Neon usage limits. These plans are for evaluation, not a promise of restaurant service availability.

## Data integrity and operations

- The app uses a small connection pool. Transactions use one dedicated connection and lock the restaurant row before booking, moving guests, blocking tables or changing restaurant settings. This preserves overlap checks across multiple app processes; separate restaurants can proceed independently.
- Every writer must use the domain functions in `lib/booking.ts` and `lib/restaurants.ts`. Do not bypass them with direct reservation inserts from integrations or jobs: overlap protection includes application-level locking. Foreign keys also reject reservations or table blocks referencing another restaurant's tables.
- Schema migrations have checksums, run atomically, and use a PostgreSQL advisory lock so multiple startups cannot apply them simultaneously. Add a new SQL file to change a deployed schema; never edit an already applied migration.
- Use your provider's backups or `pg_dump`, and test restore procedures. Keep production and test databases separate. `npm test` starts an isolated PostgreSQL instance and never reads `.env.local` or production data.
- Configure monitoring for `/api/health` and application errors. Rotate credentials if exposed, and restrict database network access where the provider supports it.
- Before taking real customers: add abuse protection, password recovery, email delivery, payment verification and restaurant-specific time zones. All restaurants currently share the server time zone. Subscription activation still does not charge a payment, and notification emails are queued but not sent.

References: [node-postgres transactions](https://node-postgres.com/features/transactions), [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app), [Render Next.js deployment](https://render.com/docs/deploy-nextjs-app), [Render free limits](https://render.com/docs/free).

## Private local database viewer

Run `npm run db:studio` and open `http://127.0.0.1:5555`. The viewer only binds to the local loopback interface, checks the request host, and only connects to a local PostgreSQL server. Do not expose this port through a public tunnel or deploy the viewer as a public service.

Set `PLATFORM_OWNER_EMAIL` in `.env.local` first. If that owner has no administrator account, the viewer writes a one-time password-setup link to `data/database-owner-setup.txt`. Open that private link on your computer and choose a password of 12–128 characters. The link expires after 15 minutes and becomes invalid after setup. Restart the viewer to generate a new link if necessary. It cannot reset an existing owner's password; use the owner-restricted `admin:create` command for recovery.

Sign in with the configured owner email and password. Every table requires an authenticated viewer session; restaurant logins and other admin accounts cannot access it. Passwords and session tokens remain hidden, database reads run in read-only transactions, logout revokes the session, and sessions expire after 10 idle minutes or 30 minutes total. A new viewer login revokes the previous viewer session. Password resets also invalidate existing viewer sessions.

This protects application access. Anyone who controls your operating-system account, reads your database credentials, or has PostgreSQL superuser/provider access can still bypass application controls. Use a private OS account, protect `.env.local` and `data/`, and restrict provider access to your own account with MFA when deploying.


## Email (booking confirmations and password resets)

The app sends email through [Resend](https://resend.com) (free for 3,000 emails a month).

1. Create a Resend account and add your domain under **Domains** (e.g. `nexzo.co.mz`). Add the DNS records Resend shows at your domain provider and wait until the domain is **Verified**. Without a verified domain, Resend only delivers to your own address.
2. Under **API Keys**, create a key with *Sending access*. Keep it private.
3. Set `RESEND_API_KEY` and `EMAIL_FROM` (an address on the verified domain) on Render, and in `.env.local` for local testing. `APP_URL` must be the public HTTPS address, because password reset links use it.

What gets sent:

- **Booking confirmations** to guests, right after they book. Replies go to the restaurant's account email. If a send fails, it is retried (up to 5 times) after the next booking or when a restaurant opens its reservations page. Each reservation shows *Email de confirmação: na fila / enviado / falhou* in the dashboard.
- **Password reset links** ("Esqueceu-se da palavra-passe?" on the login page), valid once for 1 hour. The page shows the same message whether or not the email has an account.
- **A notice after a password change** in Definições.

Without the two settings, confirmations stay *na fila* and nothing is sent. In development only, reset links are printed in the terminal running `npm run dev`.
