# Nexzo Reservations

Pilot operations, encrypted backups and restore verification: [OPERATIONS.md](OPERATIONS.md).

Restaurant booking software by Nexzo agency, built with Next.js, TypeScript and PostgreSQL. Requires Node.js 24.13+ and npm. See [deployment and data migration instructions](DEPLOYMENT.md).

## Run locally

```sh
npm install
npm run db:local     # keep running in a separate terminal; creates .env.local for local development
npm run db:migrate
npm run dev
npm run admin:create -- you@example.com "a-long-admin-password"   # platform admin (12+ characters)
```

- **Restaurant owners:** open http://localhost:3000, create an account, and complete the four setup steps: profile; hours, tables and rules; plan; activate.
- **Guests:** use the owner's **Public booking page**, or the embedded form under **Website booking form**.
- **Platform admin:** sign in at http://localhost:3000/admin/login.

```sh
npm test
npm run typecheck
npm run build && npm start
```

## Flow

| Who | Where | What |
| --- | --- | --- |
| Owner | `/` → `/onboarding` | Sign up, then profile, hours/tables/booking rules, plan, activation |
| Owner | `/dashboard` | Floor by time, guest list, move tables, seat / complete / no-show / cancel |
| Owner | `/dashboard/website` | `<iframe>` snippet and booking link for the restaurant's website |
| Owner | `/dashboard/settings`, `/dashboard/subscription` | Edit setup; switch, cancel or resume the plan |
| Guest | `/book/[slug]`, `/embed/[slug]` | Date, time and party size → availability check → alternative times or contact details → recheck and save → confirmation |
| Admin | `/admin`, `/admin/subscriptions`, `/admin/activity` | Suspend/reactivate restaurants, set plan and status, platform activity log |

Online booking runs only when the restaurant is active, onboarding is complete, and its subscription is `active`.

## Configuration

- `DATABASE_URL`: required PostgreSQL connection URL, stored in `.env.local` or the hosting provider's secret settings.
- `APP_URL`: public origin used in the embed snippet (default: derived from the request).
- Plan names, prices (MZN) and table limits live in `lib/plans.ts`.

## Current limitations

- **Email delivery:** Resend sends confirmations and password resets when configured. Check delivery status before onboarding customers.
- **Payments:** activating a subscription records it as active without charging. Billing (e.g. M-Pesa, card) must be added before charging customers.
- **Guest self-service:** guests change or cancel by contacting the restaurant.
- **Accounts:** password reset and login throttling are implemented. Email verification and staff roles are not implemented; throttling is in memory per app instance.
- **Time zones:** dates and times use the server's local calendar. Set restaurant time zones before serving restaurants in different zones.

The runtime uses PostgreSQL with pooled connections and restaurant-scoped transaction locks. The original SQLite file can be imported once into an empty PostgreSQL database using `npm run db:import-sqlite -- data/gather.sqlite`. The importer leaves the source unchanged and preserves accounts and reservations. Read [DEPLOYMENT.md](DEPLOYMENT.md) before deploying or importing data.
