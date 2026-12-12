import { saveProfileAction, saveSetupAction, addTableAction, removeTableAction, setTableOnlineAction, choosePlanAction } from '../actions';
import { WEEKDAYS } from '../../lib/booking';
import { plans, formatPrice } from '../../lib/plans';
import type { Hours, PublicRestaurant, Table } from '../../lib/db';

export function ProfileForm({ restaurant, back, submit }: { restaurant: PublicRestaurant; back: string; submit: string }) {
  return (
    <form action={saveProfileAction} className="stack">
      <input type="hidden" name="back" value={back} />
      <label>Nome do restaurante<input name="name" defaultValue={restaurant.name} required maxLength={100} /></label>
      <div className="form-row">
        <label>Telefone <span>(visível para os clientes)</span><input name="phone" type="tel" defaultValue={restaurant.phone} maxLength={30} placeholder="+258 84 000 0000" autoComplete="tel" /></label>
        <label>Site <span>(opcional)</span><input name="website" defaultValue={restaurant.website} maxLength={200} placeholder="seurestaurante.co.mz" /></label>
      </div>
      <label>Endereço<input name="address" defaultValue={restaurant.address} maxLength={200} placeholder="Av. Julius Nyerere 123, Maputo" autoComplete="street-address" /></label>
      <div className="actions"><button>{submit}</button></div>
    </form>
  );
}

export function TablesEditor({ tables, back, limit }: { tables: Table[]; back: string; limit?: number }) {
  const seats = tables.reduce((n, t) => n + t.capacity, 0);
  return (
    <div className="tables-editor">
      <div className="section-heading compact">
        <div><h3>Mesas</h3><p>{tables.length} mesas · {seats} lugares{limit ? ` · limite do plano: ${limit}` : ''}</p></div>
      </div>
      <p className="hint">Mesas marcadas como <strong>só no local</strong> não recebem reservas online, mas a equipa pode sentar clientes nelas. Para bloquear uma mesa num dia ou horário, use a sala na página de serviço.</p>
      <ul className="table-chips">
        {tables.map(t => (
          <li key={t.id} className={t.online ? '' : 'offline'}>
            <span><strong>{t.name}</strong>{t.capacity} lugares</span>
            <form action={setTableOnlineAction}>
              <input type="hidden" name="back" value={back} /><input type="hidden" name="id" value={t.id} /><input type="hidden" name="online" value={t.online ? '0' : '1'} />
              <button className={`availability-toggle ${t.online ? 'on' : 'off'}`} aria-pressed={!!t.online} aria-label={`${t.name}: ${t.online ? 'disponível para reservas online' : 'só no local'}. Tocar para alterar.`}>
                {t.online ? 'Online' : 'Só no local'}
              </button>
            </form>
            <form action={removeTableAction}>
              <input type="hidden" name="back" value={back} /><input type="hidden" name="id" value={t.id} />
              <button className="icon-button" aria-label={`Remover ${t.name}`} title="Remover">×</button>
            </form>
          </li>
        ))}
      </ul>
      <form action={addTableAction} className="inline-form">
        <input type="hidden" name="back" value={back} />
        <label>Nome da mesa<input name="name" required maxLength={40} placeholder="Esplanada 1" /></label>
        <label>Lugares<input name="capacity" type="number" min={1} max={30} defaultValue={4} required /></label>
        <button className="secondary">Adicionar mesa</button>
      </form>
    </div>
  );
}

export function HoursRulesForm({ restaurant, hours, back, submit }: { restaurant: PublicRestaurant; hours: Hours[]; back: string; submit: string }) {
  // Monday first, as most restaurant schedules are written.
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <form action={saveSetupAction} className="stack">
      <input type="hidden" name="back" value={back} />
      <fieldset>
        <legend>Horário de funcionamento</legend>
        <p className="hint">Desmarque os dias de encerramento. As reservas só podem começar se houver tempo para uma permanência completa antes do fecho.</p>
        <div className="hours">
          {order.map(day => {
            const h = hours.find(x => x.weekday === day);
            return (
              <div className="hours-row" key={day}>
                <label className="check"><input type="checkbox" name={`day_${day}`} defaultChecked={!!h} />{WEEKDAYS[day]}</label>
                <label><span className="sr-only">{WEEKDAYS[day]}: abertura</span><input type="time" name={`open_${day}`} defaultValue={h?.open ?? '17:00'} step={900} /></label>
                <span aria-hidden="true">às</span>
                <label><span className="sr-only">{WEEKDAYS[day]}: fecho</span><input type="time" name={`close_${day}`} defaultValue={h?.close ?? '22:30'} step={900} /></label>
              </div>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend>Regras de reserva</legend>
        <div className="rules">
          <label>Duração da permanência
            <select name="seating_minutes" defaultValue={restaurant.seating_minutes}>
              {[60, 75, 90, 105, 120, 150, 180].map(m => <option key={m} value={m}>{m} minutos</option>)}
            </select>
          </label>
          <label>Intervalo entre horários
            <select name="slot_interval" defaultValue={restaurant.slot_interval}>
              {[15, 30, 60].map(m => <option key={m} value={m}>{m} minutos</option>)}
            </select>
          </label>
          <label>Máximo de pessoas por reserva online<input name="max_party" type="number" min={1} max={30} defaultValue={restaurant.max_party} required /></label>
          <label>Antecedência máxima (dias)<input name="max_days_ahead" type="number" min={1} max={365} defaultValue={restaurant.max_days_ahead} required /></label>
          <label>Antecedência mínima
            <select name="min_notice_minutes" defaultValue={restaurant.min_notice_minutes}>
              {[[0, 'Nenhuma'], [30, '30 minutos'], [60, '1 hora'], [120, '2 horas'], [240, '4 horas'], [1440, '1 dia']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        </div>
      </fieldset>
      <div className="actions"><button>{submit}</button></div>
    </form>
  );
}

export function PlanPicker({ current, back, submit, tableCount }: { current?: string; back: string; submit: string; tableCount: number }) {
  return (
    <form action={choosePlanAction} className="stack">
      <input type="hidden" name="back" value={back} />
      <div className="plans" role="radiogroup" aria-label="Plano de subscrição">
        {plans.map((p, i) => {
          const tooSmall = tableCount > p.tables;
          return (
            <label key={p.id} className={`plan ${tooSmall ? 'disabled' : ''}`}>
              <input type="radio" name="plan" value={p.id} defaultChecked={current ? current === p.id : i === 1} disabled={tooSmall} required />
              <span className="plan-name">{p.name}{i === 1 && <em>Popular</em>}</span>
              <span className="plan-price"><strong>{formatPrice(p.price)}</strong> / mês</span>
              <span className="plan-blurb">{p.blurb}</span>
              <ul>{p.features.map(f => <li key={f}>{f}</li>)}</ul>
              {tooSmall && <small>Tem {tableCount} mesas.</small>}
            </label>
          );
        })}
      </div>
      <div className="actions"><button>{submit}</button></div>
    </form>
  );
}
