import Link from 'next/link';
import { requireRestaurant } from '../../lib/auth';
import { database, type Reservation } from '../../lib/db';
import { getHours, allTimes, today, validDate, validTime, toMinutes, fromMinutes, formatDate, addDays } from '../../lib/booking';
import { activeTables, blocksOn, formatBlock } from '../../lib/restaurants';
import { updateReservationAction, assignTableAction, blockTableAction, unblockTableAction } from '../actions';
import { notificationLabel } from '../../lib/locale';
import { after } from 'next/server';
import { deliverPending } from '../../lib/notifications';
import { RefreshReservations } from '../ui/WorkspaceNavigation';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Reservas e mesas' };

const LABEL: Record<string, string> = {
  confirmed: 'Confirmada',
  seated: 'Sentados',
  completed: 'Concluída',
  cancelled: 'Cancelada',
  no_show: 'Falta',
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const r = await requireRestaurant();
  // Retry confirmation emails that couldn't be sent earlier (e.g. the email provider was down).
  after(() => deliverPending(database()).catch((e) => console.error('Email delivery failed:', e)));
  const db = database();
  const times = allTimes(r, await getHours(db, r.id));
  const date = query.date && validDate(query.date) ? query.date : today();
  const now = new Date();
  const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(Math.floor(now.getMinutes() / 15) * 15).padStart(2, '0')}`;
  const time = query.time && validTime(query.time) ? query.time : (times.find((t) => t >= nowTime) ?? times[0] ?? '19:00');
  const view = query.view === 'tables' ? 'tables' : 'reservations';
  const search = (query.q ?? '').trim().slice(0, 100);
  const status = query.status && Object.hasOwn(LABEL, query.status) ? query.status : '';
  const serviceUrl = (nextView = view, nextDate = date, filtered = true) =>
    '/dashboard?' +
    new URLSearchParams({
      date: nextDate,
      time,
      view: nextView,
      ...(filtered && search ? { q: search } : {}),
      ...(filtered && status ? { status } : {}),
    });
  const back = serviceUrl();

  const tables = await activeTables(db, r.id);
  const reservations = (await db
    .prepare(
      `SELECT r.*, t.name AS table_name,
      (SELECT n.status FROM notifications n WHERE n.reservation_id=r.id ORDER BY n.id DESC LIMIT 1) AS confirmation
    FROM reservations r JOIN tables t ON t.id=r.table_id WHERE r.restaurant_id=? AND r.date=? ORDER BY r.time, r.id`,
    )
    .all(r.id, date)) as (Reservation & { confirmation: string | null })[];
  const active = reservations.filter((x) => x.status === 'confirmed' || x.status === 'seated');
  const matching = reservations.filter(
    (x) =>
      (!status || x.status === status) &&
      (!search ||
        [x.name, x.email, x.phone, x.code ?? ''].some((value) =>
          value.toLocaleLowerCase('pt-MZ').includes(search.toLocaleLowerCase('pt-MZ')),
        )),
  );
  const at = toMinutes(time);
  const holding = new Map(active.filter((x) => at >= toMinutes(x.time) && at < toMinutes(x.time) + x.duration).map((x) => [x.table_id, x]));
  const blocks = await blocksOn(db, r.id, date);
  const blockedNow = new Map(blocks.filter((b) => at >= b.start_min && at < b.end_min).map((b) => [b.table_id, b]));
  const unavailable = new Set([...holding.keys(), ...blockedNow.keys()]);
  const counts = Object.fromEntries(Object.keys(LABEL).map((s) => [s, reservations.filter((x) => x.status === s).length]));

  return (
    <main className={`dashboard service-page view-${view}`}>
      <header className="page-header">
        <div>
          <p className="eyebrow">{date === today() ? 'Hoje' : formatDate(date)}</p>
          <h1>{view === 'tables' ? 'Mesas e disponibilidade' : 'Reservas'}</h1>
          <p className="subtle">
            {view === 'tables' ? 'Veja a sala e bloqueie mesas quando precisar.' : 'Encontre os seus clientes e acompanhe as chegadas.'}
          </p>
        </div>
        <Link className="button" href={`/book/${r.slug}`} target="_blank" rel="noreferrer">
          ＋ Nova reserva
        </Link>
      </header>
      {query.welcome && (
        <p className="notice success" role="status">
          A sua subscrição está activa e a página de reservas está disponível. Próximo passo:{' '}
          <Link href="/dashboard/website">adicione o formulário de reservas ao seu site</Link>.
        </p>
      )}
      {query.error && (
        <p className="notice error" role="alert">
          {query.error}
        </p>
      )}
      {query.saved === 'table' && !query.error && (
        <p className="notice success" role="status">
          Disponibilidade da mesa actualizada.
        </p>
      )}

      <nav className="service-views" aria-label="Vista do serviço">
        <Link href={serviceUrl('reservations')} aria-current={view === 'reservations' ? 'page' : undefined}>
          Reservas <span>{reservations.length}</span>
        </Link>
        <Link href={serviceUrl('tables')} aria-current={view === 'tables' ? 'page' : undefined}>
          Mesas <span>{tables.length}</span>
        </Link>
      </nav>
      <form className={`toolbar service-toolbar ${view}`} key={`${view}-${date}-${time}`}>
        <input type="hidden" name="view" value={view} />
        {search && <input type="hidden" name="q" value={search} />}
        {status && <input type="hidden" name="status" value={status} />}
        <Link className="button secondary small previous-day" href={serviceUrl(view, addDays(date, -1))} aria-label="Dia anterior">
          ←
        </Link>
        <label>
          Data do serviço
          <input type="date" name="date" defaultValue={date} required />
        </label>
        <Link className="button secondary small next-day" href={serviceUrl(view, addDays(date, 1))} aria-label="Dia seguinte">
          →
        </Link>
        {view === 'tables' ? (
          <label>
            Sala às
            <select name="time" defaultValue={time}>
              {(times.includes(time) ? times : [time, ...times]).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="time" value={time} />
        )}
        <button className="secondary apply-service">Ver {view === 'tables' ? 'mesas' : 'reservas'}</button>
        {date !== today() && (
          <Link href={serviceUrl(view, today())} className="text-link">
            Voltar a hoje
          </Link>
        )}
      </form>

      <section className="stats">
        <div>
          <span>Reservas</span>
          <strong>{active.length}</strong>
          <small>Confirmados e sentados</small>
        </div>
        <div>
          <span>Clientes esperados</span>
          <strong>{active.reduce((n, x) => n + x.guests, 0)}</strong>
          <small>Para este dia</small>
        </div>
        <div>
          <span>Mesas livres</span>
          <strong>
            {tables.length - unavailable.size}
            <em> / {tables.length}</em>
          </strong>
          <small>Às {time}</small>
        </div>
        <div>
          <span>Resultados</span>
          <strong>
            {counts.completed}
            <em> concluídas</em>
          </strong>
          <small>
            {counts.no_show} faltas · {counts.cancelled} canceladas
          </small>
        </div>
      </section>

      {view === 'tables' && (
        <section className="panel" id="tables">
          <div className="section-heading">
            <div>
              <h2>Sala</h2>
              <p>Ocupação das mesas às {time}</p>
            </div>
            <div className="legend">
              <span className="free">Livre</span>
              <span className="booked">Reservada</span>
              <span className="seated">Sentados</span>
              <span className="blocked">Indisponível</span>
            </div>
          </div>
          <p className="hint">
            Este mapa mostra as reservas às {time}. Para adicionar mesas ou alterar a capacidade, abra{' '}
            <Link href="/dashboard/settings">Definições</Link>.
          </p>
          <div className="floor">
            {tables.map((t) => {
              const res = holding.get(t.id);
              const blockNow = blockedNow.get(t.id);
              const own = blocks.filter((b) => b.table_id === t.id);
              return (
                <div key={t.id} className={`dining-table ${blockNow ? 'blocked' : res ? res.status : 'free'}`}>
                  <strong>{t.name}</strong>
                  <span>
                    {t.capacity} lugares{!t.online && ' · só no local'}
                  </span>
                  <small>{blockNow ? 'Indisponível' : res ? `${res.name.split(' ')[0]} · ${res.guests} · ${res.time}` : 'Livre'}</small>
                  {own.length > 0 && (
                    <ul className="table-blocks" aria-label={`Bloqueios de ${t.name}`}>
                      {own.map((b) => (
                        <li key={b.id}>
                          <span>
                            {formatBlock(b)}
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
                        <label className="check">
                          <input type="checkbox" name="all_day" />
                          Todo o dia
                        </label>
                        <label>
                          Motivo <span>(opcional)</span>
                          <input name="reason" maxLength={80} placeholder="Evento privado" />
                        </label>
                        <button className="small">Bloquear mesa</button>
                      </form>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {view === 'reservations' && (
        <section className="panel" id="reservations">
          <div className="section-heading">
            <div>
              <h2>Lista de clientes</h2>
              <p>
                {reservations.length} {reservations.length === 1 ? 'reserva' : 'reservas'} em {formatDate(date)}
              </p>
            </div>
            <RefreshReservations />
          </div>
          <form className="reservation-filters" role="search" aria-label="Pesquisar reservas" key={`${search}-${status}`}>
            <input type="hidden" name="view" value="reservations" />
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="time" value={time} />
            <label>
              Procurar cliente
              <input type="search" name="q" defaultValue={search} placeholder="Nome, email, telefone ou referência" maxLength={100} />
            </label>
            <label>
              Estado
              <select name="status" defaultValue={status}>
                <option value="">Todas as reservas</option>
                {Object.entries(LABEL).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button className="secondary">Pesquisar</button>
            {(search || status) && <Link href={serviceUrl('reservations', date, false)}>Limpar filtros</Link>}
          </form>
          {reservations.length === 0 ? (
            <div className="empty">
              <h3>Ainda não há reservas para este dia.</h3>
              <p>Partilhe a página de reservas ou adicione o formulário ao seu site.</p>
              <Link href="/dashboard/website">Obter formulário de reservas</Link>
            </div>
          ) : matching.length === 0 ? (
            <div className="empty">
              <h3>Nenhuma reserva corresponde à pesquisa.</h3>
              <p>Experimente outro nome ou estado.</p>
              <Link href={serviceUrl('reservations', date, false)}>Mostrar todas as reservas</Link>
            </div>
          ) : (
            <div className="table-scroll">
              <table className="guest-table">
                <thead>
                  <tr>
                    <th>Hora</th>
                    <th>Cliente</th>
                    <th>Pessoas</th>
                    <th>Mesa</th>
                    <th>Estado</th>
                    <th>
                      <span className="sr-only">Acções</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {matching.map((x) => {
                    const live = x.status === 'confirmed' || x.status === 'seated';
                    return (
                      <tr key={x.id} className={live ? '' : 'muted-row'}>
                        <td>
                          <strong>{x.time}</strong>
                          <small>{x.duration} min</small>
                        </td>
                        <td>
                          {x.name}
                          <small>
                            {x.email}
                            {x.phone && ` · ${x.phone}`}
                          </small>
                          {x.notes && <small className="note">“{x.notes}”</small>}
                          {x.confirmation && (
                            <small className="confirmation">Email de confirmação: {notificationLabel(x.confirmation)}</small>
                          )}
                        </td>
                        <td>
                          {x.guests} {x.guests === 1 ? 'pessoa' : 'pessoas'}
                        </td>
                        <td>
                          {live ? (
                            <form action={assignTableAction} className="assign">
                              <input type="hidden" name="id" value={x.id} />
                              <input type="hidden" name="back" value={back} />
                              <label className="sr-only" htmlFor={`table-${x.id}`}>
                                Mesa para {x.name}
                              </label>
                              <select id={`table-${x.id}`} name="table" defaultValue={x.table_id}>
                                {tables
                                  .filter((t) => t.capacity >= x.guests || t.id === x.table_id)
                                  .map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.name} ({t.capacity})
                                    </option>
                                  ))}
                              </select>
                              <button className="text-button">Mover</button>
                            </form>
                          ) : (
                            x.table_name
                          )}
                        </td>
                        <td>
                          <span className={`status ${x.status}`}>{LABEL[x.status] ?? x.status}</span>
                        </td>
                        <td>
                          {live && (
                            <form action={updateReservationAction} className="row-actions">
                              <input type="hidden" name="id" value={x.id} />
                              <input type="hidden" name="back" value={back} />
                              {x.status === 'confirmed' && (
                                <>
                                  <button name="status" value="seated" className="small">
                                    Sentar
                                  </button>
                                  <button name="status" value="no_show" className="text-button">
                                    Falta
                                  </button>
                                  <button name="status" value="cancelled" className="text-button danger">
                                    Cancelar
                                  </button>
                                </>
                              )}
                              {x.status === 'seated' && (
                                <button name="status" value="completed" className="small secondary">
                                  Concluir visita
                                </button>
                              )}
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
