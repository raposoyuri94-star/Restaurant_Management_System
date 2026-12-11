# Nexzo Reservations

Restaurant booking software by Nexzo agency, built with Next.js, TypeScript and SQLite. Requires Node.js 24.13+ and npm.

## Run locally

```sh
npm install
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

- `DATABASE_PATH`: SQLite file (default `data/gather.sqlite`, ignored by Git). Older databases upgrade in place on start-up.
- `APP_URL`: public origin used in the embed snippet (default: derived from the request).
- Plan names, prices (MZN) and table limits live in `lib/plans.ts`.

## Not built yet

- **Email delivery:** guest confirmations are written to the `notifications` table with status `queued`. Nothing sends them yet; connect an email provider that processes queued rows.
- **Payments:** activating a subscription records it as active without charging. Billing (e.g. M-Pesa, card) must be added before charging customers.
- **Guest self-service:** guests change or cancel by contacting the restaurant.
- **Accounts:** no password reset, email verification, staff roles or rate limiting.
- **Time zones:** dates and times use the server's local calendar. Set restaurant time zones before serving restaurants in different zones.

SQLite needs persistent local storage and a Node runtime, so don't deploy this unchanged to serverless hosting. For multiple instances, migrate to PostgreSQL and keep the transactional booking checks.
