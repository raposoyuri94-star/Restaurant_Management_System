# Pilot operations

Start with one restaurant. Use `/admin/operations` to review booking counts and email failures each day; customer details and passwords are not exposed by the public health checks.

## Menu changes

Restaurant owners edit `/dashboard/menu`. **Guardar rascunho** does not change the website. **Publicar menu** publishes the current document. Bean loads the public menu when its page opens or reloads; edits do not require rebuilding its website. Unavailable dishes are omitted from ordering. If menu loading fails, Bean shows an unavailable message instead of silently displaying outdated prices.

## Encrypted backup and restore check

From a trusted computer with Node.js 24 and dependencies installed:

```sh
npm run db:backup -- --env-file .env.neon
npm run db:backup:verify -- data/backups/<generated-name>.backup
```

Backups contain all application tables (including password hashes, reservations and menus) in one repeatable-read snapshot. They are encrypted with AES-256-GCM. `data/backups/backup-key.txt` is required to decrypt them. Keep a separate secure copy of that key and an encrypted backup outside this computer; losing both copies defeats recovery. Never commit either file or paste them into support messages.

The verifier creates a temporary PostgreSQL server bound to loopback, applies this checkout's migrations, restores the snapshot and compares every table's row checksum. It refuses nonempty or remote targets and writes `data/backups/last-restore-check.json`. It never restores into production. Use the matching application revision if the schema has since changed. This application-level export is for the small pilot; use provider recovery and standard PostgreSQL backups as the service grows.

Create a fresh backup before migrations or bulk changes and at least daily during the pilot. These commands do **not** schedule recurring backups. A local backup is not proof that Neon's automatic recovery is configured: confirm the project's recovery window in Neon **Backup & Restore**, and choose retention appropriate to how much booking history you can afford to lose. No provider recovery window was verified through this workspace.

## Monitoring

```sh
npm run ops:check -- --env-file .env.neon
```

This read-only check prints database health, booking count over the last day and email queue counts, without recipient data. It returns a failing exit code if email failures, queued emails older than five minutes or interrupted deliveries older than ten minutes exist. It does not send or retry email. Confirm actual recipient delivery in Resend; the application's `sent` status means the sending API accepted the message.

The `Production health` GitHub Actions workflow checks public database health and Bean's menu approximately every 15 minutes. GitHub may delay schedules or disable them for inactive repositories. Enable GitHub Actions failure notifications for the owner. This is pilot monitoring, not a guaranteed uptime service. Email queue monitoring remains the authenticated dashboard and the local command; no database credentials are uploaded to GitHub Actions.

For the first restaurant, review reservations and email status daily, verify one real booking with the restaurant, and keep a phone contact for incidents. Expand after these checks remain reliable and ongoing backup retention is confirmed.
