// Runs once when a server instance starts, before any request.
// Opening hours, "today" and booking times use the server's local time, and Vercel reserves the TZ
// variable (its functions run in UTC), so the app sets its time zone here. Node applies the change at once.
export function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') process.env.TZ = process.env.APP_TIME_ZONE?.trim() || 'Africa/Maputo';
}
