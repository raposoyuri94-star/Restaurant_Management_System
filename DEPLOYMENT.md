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

## Production: Vercel + Neon

The Next.js app deploys from GitHub to Vercel; PostgreSQL stays in Neon and DNS stays at Spaceship.

1. Import this repository in Vercel with the Next.js preset and Node.js 24.x. Use the default install, build and startup settings.
2. Add production environment variables:

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | Neon pooled PostgreSQL URL, including the provider's TLS settings |
| `APP_URL` | `https://reservas.nexzoagency.co` |
| `PLATFORM_OWNER_EMAIL` | Your platform owner email |
| `APP_TIME_ZONE` | Optional. Defaults to `Africa/Maputo`; Vercel reserves `TZ`, so the app sets its time zone itself at startup |
| `RESEND_API_KEY` | Private Resend sending key |
| `EMAIL_FROM` | Sender address on the exact domain verified in Resend |

3. Apply `npm run db:migrate` against the intended database before releasing code that requires a new migration. This command reads `DATABASE_URL` from the process environment or Next.js environment files; `.env.neon` is not loaded automatically. Migrations are not run automatically by Vercel's default build.
4. Deploy and check `/api/health` returns `{"status":"ok"}`. Test login and booking on the generated Vercel address.
5. Add the custom domain in Vercel, then copy its required DNS record into Spaceship. Preserve Resend's email authentication records.
6. Redeploy after changing environment variables. Test a reservation, its dashboard entry, confirmation email and password recovery.

Create the platform owner account using `npm run admin:create -- <owner-email> <password>` in a private terminal configured for the same database. The email must match `PLATFORM_OWNER_EMAIL`; passwords must contain 12?128 characters. Never commit credentials or paste them into issue reports.

Vercel Hobby is restricted to personal, non-commercial use. Review the provider's current plan terms before selling access. Configure database backups and verify a restore before accepting real bookings.

## Data integrity and operations

- The app uses a small connection pool. Transactions use one dedicated connection and lock the restaurant row before booking, moving guests, blocking tables or changing restaurant settings. This preserves overlap checks across multiple app processes; separate restaurants can proceed independently.
- Every writer must use the domain functions in `lib/booking.ts` and `lib/restaurants.ts`. Do not bypass them with direct reservation inserts from integrations or jobs: overlap protection includes application-level locking. Foreign keys also reject reservations or table blocks referencing another restaurant's tables.
- Schema migrations have checksums, run atomically, and use a PostgreSQL advisory lock so multiple startups cannot apply them simultaneously. Add a new SQL file to change a deployed schema; never edit an already applied migration.
- Use your provider's backups or `pg_dump`, and test restore procedures. Keep production and test databases separate. `npm test` starts an isolated PostgreSQL instance and never reads `.env.local` or production data.
- Configure monitoring for `/api/health` and application errors. Rotate credentials if exposed, and restrict database network access where the provider supports it.
- Login throttling, password recovery and Resend delivery are implemented. Throttling is in memory and is not shared across Vercel instances. Before scaling, add shared abuse protection, payment verification and restaurant-specific time zones. Subscription activation does not charge a payment.

References: [node-postgres transactions](https://node-postgres.com/features/transactions), [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app), [Vercel Next.js deployment](https://vercel.com/docs/frameworks/full-stack/nextjs).

## Private local database viewer

Run `npm run db:studio` and open `http://127.0.0.1:5555`. The viewer only binds to the local loopback interface, checks the request host, and only connects to a local PostgreSQL server. Do not expose this port through a public tunnel or deploy the viewer as a public service.

Set `PLATFORM_OWNER_EMAIL` in `.env.local` first. If that owner has no administrator account, the viewer writes a one-time password-setup link to `data/database-owner-setup.txt`. Open that private link on your computer and choose a password of 12–128 characters. The link expires after 15 minutes and becomes invalid after setup. Restart the viewer to generate a new link if necessary. It cannot reset an existing owner's password; use the owner-restricted `admin:create` command for recovery.

Sign in with the configured owner email and password. Every table requires an authenticated viewer session; restaurant logins and other admin accounts cannot access it. Passwords and session tokens remain hidden, database reads run in read-only transactions, logout revokes the session, and sessions expire after 10 idle minutes or 30 minutes total. A new viewer login revokes the previous viewer session. Password resets also invalidate existing viewer sessions.

This protects application access. Anyone who controls your operating-system account, reads your database credentials, or has PostgreSQL superuser/provider access can still bypass application controls. Use a private OS account, protect `.env.local` and `data/`, and restrict provider access to your own account with MFA when deploying.


## Email (booking confirmations and password resets)

The app sends email through [Resend](https://resend.com) (free for 3,000 emails a month).

1. Create a Resend account and add your domain under **Domains** (e.g. `nexzo.co.mz`). Add the DNS records Resend shows at your domain provider and wait until the domain is **Verified**. Without a verified domain, Resend only delivers to your own address.
2. Under **API Keys**, create a key with *Sending access*. Keep it private.
3. Set `RESEND_API_KEY` and `EMAIL_FROM` (an address on the verified domain) in Vercel, and in `.env.local` for local testing. `APP_URL` must be the public HTTPS address, because password reset links use it.

What gets sent:

- **Booking confirmations** to guests, right after they book. Replies go to the restaurant's account email. If a send fails, it is retried (up to 5 times) after the next booking or when a restaurant opens its reservations page. Each reservation shows *Email de confirmação: na fila / enviado / falhou* in the dashboard.
- **Password reset links** ("Esqueceu-se da palavra-passe?" on the login page), valid once for 1 hour. The page shows the same message whether or not the email has an account.
- **A notice after a password change** in Definições.

Without the two settings, confirmations stay *na fila* and nothing is sent. In development only, reset links are printed in the terminal running `npm run dev`.
