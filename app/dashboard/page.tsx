import Link from 'next/link';
import { requireRestaurant } from '../../lib/auth';
import { database, type Reservation } from '../../lib/db';
import { getHours, allTimes, today, validDate, validTime, toMinutes, fromMinutes, formatDate, addDays } from '../../lib/booking';
import { activeTables, blocksOn, formatBlock } from '../../lib/restaurants';
import { updateReservationAction, assignTableAction, blockTableAction, unblockTableAction } from '../actions';
import { after } from 'next/server';
import { deliverPending } from '../../lib/notifications';
import { RefreshReservations } from '../ui/WorkspaceNavigation';
import { DateJump, TimeJump, MenuCloser } from '../ui/DayControls';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Reservas' };

const LABEL: Record<string, string> = {
  confirmed: 'Confirmada',
  seated: 'À mesa',
  completed: 'Saiu',
  cancelled: 'Cancelada',
  no_show: 'Não veio',
};

type Row = Reservation & { confirmation: string | null };

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  // Retry confirmation emails that couldn't be sent earlier (e.g. the email provider was down).
  after(() => deliverPending(database()).catch((e) => console.error('Email delivery failed:', e)));
  const db = database();
  const times = allTimes(r, await getHours(db, r.id));
  const date = query.date && validDate(query.date) ? query.date : today();
  const isToday = date === today();
  const now = new Date();
  const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(Math.floor(now.getMinutes() / 15) * 15).padStart(2, '0')}`;
  const time = query.time && validTime(query.time) ? query.time : (times.find((t) => t >= nowTime) ?? times[0] ?? '19:00');
  const search = (query.q ?? '').trim().slice(0, 100);
  const dayUrl = (nextDate = date) => '/dashboard?' + new URLSearchParams({ date: nextDate, time });
  const back = dayUrl() + (search ? '&' + new URLSearchParams({ q: search }) : '');

  const tables = await activeTables(db, r.id);
  const reservations = (await db
    .prepare(
      `SELECT r.*, t.name AS table_name,
      (SELECT n.status FROM notifications n WHERE n.reservation_id=r.id ORDER BY n.id DESC LIMIT 1) AS confirmation
    FROM reservations r JOIN tables t ON t.id=r.table_id WHERE r.restaurant_id=? AND r.date=? ORDER BY r.time, r.id`,
    )
    .all(r.id, date)) as Row[];
  const live = (x: Row) => x.status === 'confirmed' || x.status === 'seated';
  const active = reservations.filter(live);
  const matches = (x: Row) =>
    !search || [x.name, x.email, x.phone, x.code ?? ''].some((v) => v.toLocaleLowerCase('pt-MZ').includes(search.toLocaleLowerCase('pt-MZ')));
  const upcoming = active.filter(matches);
  const finished = reservations.filter((x) => !live(x) && matches(x));
  const guests = active.reduce((n, x) => n + x.guests, 0);
  const seated = active.filter((x) => x.status === 'seated').length;

  const at = toMinutes(time);
  const holding = new Map(active.filter((x) => at >= toMinutes(x.time) && at < toMinutes(x.time) + x.duration).map((x) => [x.table_id, x]));
  const blocks = await blocksOn(db, r.id, date);
  const blockedNow = new Map(blocks.filter((b) => at >= b.start_min && at < b.end_min).map((b) => [b.table_id, b]));
  const free = tables.filter((t) => !holding.has(t.id) && !blockedNow.has(t.id)).length;

  const booking = (x: Row) => (
    <li key={x.id} className={`visit ${x.status}`}>
      <span className="booking-time">{x.time}</span>
      <div className="booking-main">
        <strong>{x.name}</strong>
        <span className="booking-meta">
          {x.guests} {x.guests === 1 ? 'pessoa' : 'pessoas'} · {x.table_name}
        </span>
        {x.notes && <span className="booking-note">“{x.notes}”</span>}
        {x.confirmation === 'failed' && <span className="booking-warning">O email de confirmação não foi enviado.</span>}
      </div>
      <div className="booking-actions">
        {x.status === 'confirmed' ? (
          <form action={updateReservationAction}>
            <input type="hidden" name="id" value={x.id} />
            <input type="hidden" name="back" value={back} />
            <button name="status" value="seated" className="small">
              Chegou
            </button>
          </form>
        ) : x.status === 'seated' ? (
          <form action={updateReservationAction}>
            <input type="hidden" name="id" value={x.id} />
            <input type="hidden" name="back" value={back} />
            <span className={`status ${x.status}`}>{LABEL[x.status]}</span>
            <button name="status" value="completed" className="small secondary">
              Saiu
            </button>
          </form>
        ) : (
          <span className={`status ${x.status}`}>{LABEL[x.status] ?? x.status}</span>
        )}
        <details className="booking-more" key={`${x.status}-${x.table_id}`}>
          <summary aria-label={`Mais opções para ${x.name}`} title="Mais opções">
            ⋯
          </summary>
          <div className="booking-menu">
            <p>
              <a href={`mailto:${x.email}`}>{x.email}</a>
              {x.phone && <a href={`tel:${x.phone.replace(/[^+\d]/g, '')}`}>{x.phone}</a>}
              {x.code && <small>Referência {x.code}</small>}
            </p>
            {live(x) && (
              <form action={assignTableAction} className="assign">
                <input type="hidden" name="id" value={x.id} />
                <input type="hidden" name="back" value={back} />
                <label>
                  Mudar de mesa
                  <select name="table" defaultValue={x.table_id}>
                    {tables
                      .filter((t) => t.capacity >= x.guests || t.id === x.table_id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} · {t.capacity} lugares
                        </option>
                      ))}
                  </select>
                </label>
                <button className="secondary small">Mudar</button>
              </form>
            )}
            {x.status === 'confirmed' && (
              <form action={updateReservationAction} className="booking-menu-actions">
                <input type="hidden" name="id" value={x.id} />
                <input type="hidden" name="back" value={back} />
                <button name="status" value="no_show" className="secondary small">
                  Não veio
                </button>
                <button name="status" value="cancelled" className="secondary small danger">
                  Cancelar reserva
                </button>
              </form>
            )}
          </div>
        </details>
      </div>
    </li>
  );

  return (
    <main className="dashboard day-page">
      <MenuCloser />
      <header className="day-header">
        <div>
          <p className="eyebrow">{isToday ? 'Hoje' : 'Reservas'}</p>
          <h1>{formatDate(date)}</h1>
          <p className="day-summary">
            {active.length === 0
              ? 'Sem reservas'
              : `${active.length} ${active.length === 1 ? 'reserva' : 'reservas'} · ${guests} ${guests === 1 ? 'pessoa' : 'pessoas'}${seated ? ` · ${seated} à mesa` : ''}`}
          </p>
        </div>
        <div className="day-controls">
          <nav className="day-switch" aria-label="Mudar de dia">
            <Link className="button secondary small" href={dayUrl(addDays(date, -1))} aria-label="Dia anterior">
              ←
            </Link>
            <DateJump date={date} />
            <Link className="button secondary small" href={dayUrl(addDays(date, 1))} aria-label="Dia seguinte">
              →
            </Link>
            {!isToday && (
              <Link className="button secondary small" href={dayUrl(today())}>
                Hoje
              </Link>
            )}
          </nav>
          <Link className="button" href={`/book/${r.slug}`} target="_blank" rel="noreferrer">
            ＋ Nova reserva
          </Link>
        </div>
      </header>

      {query.welcome && (
        <p className="notice success" role="status">
          Está tudo pronto. Último passo: <Link href="/dashboard/website">ponha o botão de reservas no seu site</Link>.
        </p>
      )}
      {query.error && (
        <p className="notice error" role="alert">
          {query.error}
        </p>
      )}
      {query.saved === 'table' && !query.error && (
        <p className="notice success" role="status">
          Mesa actualizada.
        </p>
      )}

      <div className="day-layout">
        <section className="panel day-bookings" aria-labelledby="bookings-title">
          <div className="section-heading compact">
            <h2 id="bookings-title">Reservas</h2>
            <RefreshReservations />
          </div>
          {reservations.length > 8 && (
            <form className="booking-search" role="search" aria-label="Procurar reserva" key={search}>
              <input type="hidden" name="date" value={date} />
              <input type="hidden" name="time" value={time} />
              <label className="sr-only" htmlFor="booking-search">
                Procurar cliente
              </label>
              <input id="booking-search" type="search" name="q" defaultValue={search} placeholder="Procurar por nome ou telefone" maxLength={100} />
              {search && <Link href={dayUrl()}>Limpar</Link>}
            </form>
          )}
          {reservations.length === 0 ? (
            <div className="empty">
              <h3>Ainda não há reservas para este dia.</h3>
              <p>Quando um cliente reservar, aparece aqui.</p>
              <Link href="/dashboard/website">Pôr o botão de reservas no seu site</Link>
            </div>
          ) : upcoming.length === 0 && finished.length === 0 ? (
            <div className="empty">
              <h3>Nenhuma reserva encontrada.</h3>
              <Link href={dayUrl()}>Mostrar todas</Link>
            </div>
          ) : (
            <>
              {upcoming.length > 0 ? <ol className="bookings">{upcoming.map(booking)}</ol> : <p className="subtle">Não há mais clientes por chegar.</p>}
              {finished.length > 0 && (
                <details className="finished">
                  <summary>
                    Saíram, não vieram ou cancelaram <span>{finished.length}</span>
                  </summary>
                  <ol className="bookings">{finished.map(booking)}</ol>
                </details>
              )}
            </>
          )}
        </section>

        <section className="panel day-tables" aria-labelledby="tables-title">
          <div className="section-heading compact">
            <div>
              <h2 id="tables-title">Mesas</h2>
              <p>
                {free} de {tables.length} livres
              </p>
            </div>
            <TimeJump time={time} times={times} />
          </div>
          <ul className="table-list">
            {tables.map((t) => {
              const res = holding.get(t.id);
              const blockNow = blockedNow.get(t.id);
              const own = blocks.filter((b) => b.table_id === t.id);
              const state = blockNow ? 'blocked' : res ? res.status : 'free';
              return (
                <li key={t.id} className={`table-row ${state}`}>
                  <div className="table-row-main">
                    <strong>{t.name}</strong>
                    <span>
                      {t.capacity} lugares{!t.online && ' · só no local'}
                    </span>
                  </div>
                  <span className="table-state">
                    {blockNow ? 'Bloqueada' : res ? `${res.name.split(' ')[0]} · ${res.time}` : 'Livre'}
                  </span>
                  {own.length > 0 && (
                    <ul className="table-blocks" aria-label={`Bloqueios de ${t.name}`}>
                      {own.map((b) => (
                        <li key={b.id}>
                          <span>
                            Bloqueada {formatBlock(b)}
                            {b.reason && ` · ${b.reason}`}
                          </span>
                          <form action={unblockTableAction}>
                            <input type="hidden" name="id" value={b.id} />
                            <input type="hidden" name="back" value={back} />
                            <button className="icon-button" aria-label={`Desbloquear ${t.name}, ${formatBlock(b)}`} title="Desbloquear">
                              ×
                            </button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  )}
                  {date >= today() && (
                    <details className="block-form">
                      <summary>Bloquear</summary>
                      <form action={blockTableAction} className="stack">
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="date" value={date} />
                        <input type="hidden" name="back" value={back} />
                        <label className="check">
                          <input type="checkbox" name="all_day" />
                          Todo o dia
                        </label>
                        <div className="form-row">
                          <label>
                            Das
                            <input type="time" name="from" defaultValue={time} step={900} />
                          </label>
                          <label>
                            Até
                            <input type="time" name="to" defaultValue={fromMinutes(Math.min(at + 120, 1425))} step={900} />
                          </label>
                        </div>
                        <label>
                          Motivo <span>(opcional)</span>
                          <input name="reason" maxLength={80} placeholder="Evento privado" />
                        </label>
                        <button className="small">Bloquear mesa</button>
                      </form>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="fine">
            Para adicionar mesas, abra <Link href="/dashboard/settings">Definições</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}
