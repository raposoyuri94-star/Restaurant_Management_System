import Link from 'next/link';
import { reserveAction } from '../actions';
import { database, message, type PublicRestaurant } from '../../lib/db';
import {
  getHours,
  bookable,
  allTimes,
  checkAvailability,
  validDate,
  validTime,
  today,
  addDays,
  formatDate,
  type Availability,
} from '../../lib/booking';

type Query = Record<string, string | undefined>;

export async function BookingFlow({
  restaurant: r,
  query,
  surface,
}: {
  restaurant: PublicRestaurant;
  query: Query;
  surface: 'book' | 'embed';
}) {
  const db = database();
  const base = `/${surface}/${r.slug}`;
  const contact = [r.phone, r.address].filter(Boolean).join(' · ');

  // Step 3: confirmation (looked up by unguessable reference; shows no guest details).
  if (query.ref && /^[A-Z2-9]{10}$/.test(query.ref)) {
    const res = (await db
      .prepare('SELECT date,time,guests,status FROM reservations WHERE code=? AND restaurant_id=?')
      .get(query.ref, r.id)) as { date: string; time: string; guests: number; status: string } | undefined;
    if (res) {
      return (
        <div className="flow">
          <Steps current={3} />
          <div className="booking-done">
            <span className="check-badge" aria-hidden="true">
              ✓
            </span>
            <h2>{res.status === 'cancelled' ? 'Esta reserva foi cancelada.' : 'A sua reserva está confirmada.'}</h2>
            <p>{r.name} espera por si.</p>
            <dl className="summary">
              <div>
                <dt>Data</dt>
                <dd>{formatDate(res.date)}</dd>
              </div>
              <div>
                <dt>Hora</dt>
                <dd>{res.time}</dd>
              </div>
              <div>
                <dt>Pessoas</dt>
                <dd>
                  {res.guests} {res.guests === 1 ? 'pessoa' : 'pessoas'}
                </dd>
              </div>
              <div>
                <dt>Referência</dt>
                <dd className="mono">{query.ref}</dd>
              </div>
            </dl>
            <p className="fine">
              Guarde a referência. Para alterar ou cancelar, contacte o restaurante
              {r.phone ? (
                <>
                  {' '}
                  pelo <a href={`tel:${r.phone.replace(/[^+\d]/g, '')}`}>{r.phone}</a>
                </>
              ) : (
                ''
              )}
              .
            </p>
            <Link className="button secondary" href={base}>
              Fazer outra reserva
            </Link>
          </div>
        </div>
      );
    }
  }

  const open = await bookable(db, r);
  if (!open.ok)
    return (
      <div className="flow">
        <div className="empty">
          <h2>Reservas online indisponíveis</h2>
          <p>{open.reason}</p>
          {contact && <p>{contact}</p>}
        </div>
      </div>
    );

  const hours = await getHours(db, r.id);
  const times = allTimes(r, hours);
  const first = today();
  const date = query.date && validDate(query.date) && query.date >= first ? query.date : first;
  const time =
    query.time && validTime(query.time) ? query.time : times.includes('19:00') ? '19:00' : (times[Math.floor(times.length / 2)] ?? '19:00');
  const guests = Math.min(Math.max(Number(query.guests) || 2, 1), r.max_party);

  // Step 1 → "Mesa disponível?"
  let result: Availability | undefined,
    checkError = '';
  if (query.date && query.time && query.guests && !query.edit) {
    try {
      result = await checkAvailability(db, r, hours, { date: query.date, time: query.time, guests: Number(query.guests) });
    } catch (e) {
      checkError = message(e, 'Verifique os dados seleccionados.');
    }
  }
  const link = (d: string, t: string, extra = '') => `${base}?${new URLSearchParams({ date: d, time: t, guests: String(guests) })}${extra}`;

  // Step 2: contact details.
  if (result?.available) {
    return (
      <div className="flow">
        <Steps current={2} />
        <div className="selection">
          <span className="available-dot" aria-hidden="true" />
          <p>
            <strong>Mesa disponível</strong> · {formatDate(query.date!)} às {query.time} · {guests} {guests === 1 ? 'pessoa' : 'pessoas'}
          </p>
          <Link href={link(query.date!, query.time!, '&edit=1')}>Alterar</Link>
        </div>
        {query.error && (
          <p role="alert" className="notice error">
            {query.error}
          </p>
        )}
        <form action={reserveAction} className="stack">
          <input type="hidden" name="slug" value={r.slug} />
          <input type="hidden" name="surface" value={surface} />
          <input type="hidden" name="date" value={query.date} />
          <input type="hidden" name="time" value={query.time} />
          <input type="hidden" name="guests" value={guests} />
          <label>
            Nome completo
            <input name="name" autoComplete="name" maxLength={100} required />
          </label>
          <div className="form-row">
            <label>
              Email
              <input type="email" name="email" autoComplete="email" maxLength={254} required />
            </label>
            <label>
              Telefone <span>(opcional)</span>
              <input type="tel" name="phone" autoComplete="tel" maxLength={30} />
            </label>
          </div>
          <label>
            Observações para o restaurante <span>(opcional)</span>
            <textarea name="notes" maxLength={500} rows={3} placeholder="Alergias, cadeira de bebé, celebração…" />
          </label>
          <button>Confirmar reserva</button>
          <p className="fine">A disponibilidade é verificada novamente ao confirmar. Não é necessário pagar.</p>
        </form>
      </div>
    );
  }

  return (
    <div className="flow">
      <Steps current={1} />
      {query.error && (
        <p role="alert" className="notice error">
          {query.error}
        </p>
      )}
      {checkError && (
        <p role="alert" className="notice error">
          {checkError}
        </p>
      )}
      <form action={base} className="stack">
        <div className="form-row three">
          <label>
            Data
            <input type="date" name="date" min={first} max={addDays(first, r.max_days_ahead)} defaultValue={date} required />
          </label>
          <label>
            Hora
            <select name="time" defaultValue={time}>
              {times.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Pessoas
            <select name="guests" defaultValue={guests}>
              {Array.from({ length: r.max_party }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1} {i === 0 ? 'pessoa' : 'pessoas'}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button>Verificar disponibilidade</button>
      </form>
      {result && !result.available && (
        <div className="alternatives" role="status">
          <h3>{result.reason}</h3>
          {result.alternatives.length ? (
            <>
              <p>
                {result.alternatives[0].date === query.date
                  ? 'Estes horários estão disponíveis nesse dia:'
                  : `Os próximos horários disponíveis são em ${formatDate(result.alternatives[0].date)}:`}
              </p>
              <ul>
                {result.alternatives.map((a) => (
                  <li key={a.date + a.time}>
                    <Link className="time-pill" href={link(a.date, a.time)}>
                      {a.date === query.date ? a.time : `${formatDate(a.date)} · ${a.time}`}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              Não há mesas para {guests} disponíveis na próxima semana. {r.phone ? `Ligue para ${r.phone}.` : 'Contacte o restaurante.'}
            </p>
          )}
        </div>
      )}
      <p className="fine">
        As mesas são reservadas durante {r.seating_minutes} minutos. Reservas online para até {r.max_party} pessoas.
      </p>
    </div>
  );
}

function Steps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol className="steps" aria-label="Progresso da reserva">
      {['Data e hora', 'Os seus dados', 'Confirmada'].map((label, i) => (
        <li
          key={label}
          className={i + 1 === current ? 'current' : i + 1 < current ? 'done' : ''}
          aria-current={i + 1 === current ? 'step' : undefined}
        >
          <span>{i + 1 < current ? '✓' : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}
