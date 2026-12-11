import Link from 'next/link';
import { requireRestaurant } from '../../lib/auth';
import { database, type Reservation } from '../../lib/db';
import { getHours, allTimes, today, validDate, validTime, toMinutes, formatDate, addDays } from '../../lib/booking';
import { activeTables } from '../../lib/restaurants';
import { updateReservationAction, assignTableAction } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Service' };

const LABEL: Record<string, string> = { confirmed: 'Confirmed', seated: 'Seated', completed: 'Completed', cancelled: 'Cancelled', no_show: 'No-show' };

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  const db = database();
  const times = allTimes(r, getHours(db, r.id));
  const date = query.date && validDate(query.date) ? query.date : today();
  const now = new Date();
  const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(Math.floor(now.getMinutes() / 15) * 15).padStart(2, '0')}`;
  const time = query.time && validTime(query.time) ? query.time : times.find(t => t >= nowTime) ?? times[0] ?? '19:00';
  const back = `/dashboard?date=${date}&time=${time}`;

  const tables = activeTables(db, r.id);
  const reservations = db.prepare(`SELECT r.*, t.name AS table_name,
      (SELECT n.status FROM notifications n WHERE n.reservation_id=r.id ORDER BY n.id DESC LIMIT 1) AS confirmation
    FROM reservations r JOIN tables t ON t.id=r.table_id WHERE r.restaurant_id=? AND r.date=? ORDER BY r.time, r.id`).all(r.id, date) as (Reservation & { confirmation: string | null })[];
  const active = reservations.filter(x => x.status === 'confirmed' || x.status === 'seated');
  const at = toMinutes(time);
  const holding = new Map(active.filter(x => at >= toMinutes(x.time) && at < toMinutes(x.time) + x.duration).map(x => [x.table_id, x]));
  const counts = Object.fromEntries(Object.keys(LABEL).map(s => [s, reservations.filter(x => x.status === s).length]));

  return (
    <main className="dashboard">
      <header className="page-header">
        <div>
          <p className="eyebrow">{date === today() ? 'Today' : formatDate(date)}</p>
          <h1>Service overview</h1>
        </div>
        <Link className="button" href={`/book/${r.slug}`} target="_blank">New reservation</Link>
      </header>
      {query.welcome && <p className="notice success" role="status">Your subscription is active and your booking page is live. Next: <Link href="/dashboard/website">add the booking form to your website</Link>.</p>}
      {query.error && <p className="notice error" role="alert">{query.error}</p>}

      <form className="toolbar">
        <Link className="button secondary small" href={`/dashboard?date=${addDays(date, -1)}&time=${time}`} aria-label="Previous day">←</Link>
        <label>Service date<input type="date" name="date" defaultValue={date} required /></label>
        <Link className="button secondary small" href={`/dashboard?date=${addDays(date, 1)}&time=${time}`} aria-label="Next day">→</Link>
        <label>Floor at<select name="time" defaultValue={time}>{(times.includes(time) ? times : [time, ...times]).map(t => <option key={t}>{t}</option>)}</select></label>
        <button className="secondary">Show</button>
        {date !== today() && <Link href="/dashboard" className="text-link">Back to today</Link>}
      </form>

      <section className="stats">
        <div><span>Bookings</span><strong>{active.length}</strong><small>Confirmed & seated</small></div>
        <div><span>Expected guests</span><strong>{active.reduce((n, x) => n + x.guests, 0)}</strong><small>For this day</small></div>
        <div><span>Free tables</span><strong>{tables.length - holding.size}<em> / {tables.length}</em></strong><small>At {time}</small></div>
        <div><span>Outcomes</span><strong>{counts.completed}<em> done</em></strong><small>{counts.no_show} no-show · {counts.cancelled} cancelled</small></div>
      </section>

      <section className="panel">
        <div className="section-heading">
          <div><h2>Floor</h2><p>Who holds each table at {time}</p></div>
          <div className="legend"><span className="free">Free</span><span className="booked">Booked</span><span className="seated">Seated</span></div>
        </div>
        <div className="floor">
          {tables.map(t => {
            const res = holding.get(t.id);
            return (
              <div key={t.id} className={`dining-table ${res ? res.status : 'free'}`}>
                <strong>{t.name}</strong>
                <span>{t.capacity} seats</span>
                <small>{res ? `${res.name.split(' ')[0]} · ${res.guests} · ${res.time}` : 'Free'}</small>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel" id="reservations">
        <div className="section-heading">
          <div><h2>Guest list</h2><p>{reservations.length} {reservations.length === 1 ? 'booking' : 'bookings'} on {formatDate(date)}</p></div>
        </div>
        {reservations.length === 0 ? (
          <div className="empty">
            <h3>No bookings for this day yet.</h3>
            <p>Share your booking page or add the booking form to your website.</p>
            <Link href="/dashboard/website">Get the booking form</Link>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="guest-table">
              <thead><tr><th>Time</th><th>Guest</th><th>Party</th><th>Table</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {reservations.map(x => {
                  const live = x.status === 'confirmed' || x.status === 'seated';
                  return (
                    <tr key={x.id} className={live ? '' : 'muted-row'}>
                      <td><strong>{x.time}</strong><small>{x.duration} min</small></td>
                      <td>
                        {x.name}
                        <small>{x.email}{x.phone && ` · ${x.phone}`}</small>
                        {x.notes && <small className="note">“{x.notes}”</small>}
                        {x.confirmation && <small className="confirmation">Confirmation email {x.confirmation}</small>}
                      </td>
                      <td>{x.guests} {x.guests === 1 ? 'guest' : 'guests'}</td>
                      <td>
                        {live ? (
                          <form action={assignTableAction} className="assign">
                            <input type="hidden" name="id" value={x.id} /><input type="hidden" name="back" value={back} />
                            <label className="sr-only" htmlFor={`table-${x.id}`}>Table for {x.name}</label>
                            <select id={`table-${x.id}`} name="table" defaultValue={x.table_id}>
                              {tables.filter(t => t.capacity >= x.guests || t.id === x.table_id).map(t => <option key={t.id} value={t.id}>{t.name} ({t.capacity})</option>)}
                            </select>
                            <button className="text-button">Move</button>
                          </form>
                        ) : x.table_name}
                      </td>
                      <td><span className={`status ${x.status}`}>{LABEL[x.status] ?? x.status}</span></td>
                      <td>{live && (
                        <form action={updateReservationAction} className="row-actions">
                          <input type="hidden" name="id" value={x.id} /><input type="hidden" name="back" value={back} />
                          {x.status === 'confirmed' && <>
                            <button name="status" value="seated" className="small">Seat</button>
                            <button name="status" value="no_show" className="text-button">No-show</button>
                            <button name="status" value="cancelled" className="text-button danger">Cancel</button>
                          </>}
                          {x.status === 'seated' && <button name="status" value="completed" className="small secondary">Complete visit</button>}
                        </form>
                      )}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
