import { saveProfileAction, saveSetupAction, addTableAction, removeTableAction, choosePlanAction } from '../actions';
import { WEEKDAYS } from '../../lib/booking';
import { plans, formatPrice } from '../../lib/plans';
import type { Hours, PublicRestaurant, Table } from '../../lib/db';

export function ProfileForm({ restaurant, back, submit }: { restaurant: PublicRestaurant; back: string; submit: string }) {
  return (
    <form action={saveProfileAction} className="stack">
      <input type="hidden" name="back" value={back} />
      <label>Restaurant name<input name="name" defaultValue={restaurant.name} required maxLength={100} /></label>
      <div className="form-row">
        <label>Phone <span>(shown to guests)</span><input name="phone" type="tel" defaultValue={restaurant.phone} maxLength={30} placeholder="+258 84 000 0000" autoComplete="tel" /></label>
        <label>Website <span>(optional)</span><input name="website" defaultValue={restaurant.website} maxLength={200} placeholder="yourrestaurant.co.mz" /></label>
      </div>
      <label>Address<input name="address" defaultValue={restaurant.address} maxLength={200} placeholder="Av. Julius Nyerere 123, Maputo" autoComplete="street-address" /></label>
      <div className="actions"><button>{submit}</button></div>
    </form>
  );
}

export function TablesEditor({ tables, back, limit }: { tables: Table[]; back: string; limit?: number }) {
  const seats = tables.reduce((n, t) => n + t.capacity, 0);
  return (
    <div className="tables-editor">
      <div className="section-heading compact">
        <div><h3>Tables</h3><p>{tables.length} tables · {seats} seats{limit ? ` · plan allows ${limit}` : ''}</p></div>
      </div>
      <ul className="table-chips">
        {tables.map(t => (
          <li key={t.id}>
            <span><strong>{t.name}</strong>{t.capacity} seats</span>
            <form action={removeTableAction}>
              <input type="hidden" name="back" value={back} /><input type="hidden" name="id" value={t.id} />
              <button className="icon-button" aria-label={`Remove ${t.name}`} title="Remove">×</button>
            </form>
          </li>
        ))}
      </ul>
      <form action={addTableAction} className="inline-form">
        <input type="hidden" name="back" value={back} />
        <label>Table name<input name="name" required maxLength={40} placeholder="Patio 1" /></label>
        <label>Seats<input name="capacity" type="number" min={1} max={30} defaultValue={4} required /></label>
        <button className="secondary">Add table</button>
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
        <legend>Opening hours</legend>
        <p className="hint">Untick a day to close it. Guests can book any start time that leaves a full seating before closing.</p>
        <div className="hours">
          {order.map(day => {
            const h = hours.find(x => x.weekday === day);
            return (
              <div className="hours-row" key={day}>
                <label className="check"><input type="checkbox" name={`day_${day}`} defaultChecked={!!h} />{WEEKDAYS[day]}</label>
                <label><span className="sr-only">{WEEKDAYS[day]} opens</span><input type="time" name={`open_${day}`} defaultValue={h?.open ?? '17:00'} step={900} /></label>
                <span aria-hidden="true">to</span>
                <label><span className="sr-only">{WEEKDAYS[day]} closes</span><input type="time" name={`close_${day}`} defaultValue={h?.close ?? '22:30'} step={900} /></label>
              </div>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend>Booking rules</legend>
        <div className="rules">
          <label>Seating length
            <select name="seating_minutes" defaultValue={restaurant.seating_minutes}>
              {[60, 75, 90, 105, 120, 150, 180].map(m => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </label>
          <label>Start times every
            <select name="slot_interval" defaultValue={restaurant.slot_interval}>
              {[15, 30, 60].map(m => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </label>
          <label>Largest online party<input name="max_party" type="number" min={1} max={30} defaultValue={restaurant.max_party} required /></label>
          <label>Book up to (days ahead)<input name="max_days_ahead" type="number" min={1} max={365} defaultValue={restaurant.max_days_ahead} required /></label>
          <label>Minimum notice
            <select name="min_notice_minutes" defaultValue={restaurant.min_notice_minutes}>
              {[[0, 'None'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [1440, '1 day']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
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
      <div className="plans" role="radiogroup" aria-label="Subscription plan">
        {plans.map((p, i) => {
          const tooSmall = tableCount > p.tables;
          return (
            <label key={p.id} className={`plan ${tooSmall ? 'disabled' : ''}`}>
              <input type="radio" name="plan" value={p.id} defaultChecked={current ? current === p.id : i === 1} disabled={tooSmall} required />
              <span className="plan-name">{p.name}{i === 1 && <em>Popular</em>}</span>
              <span className="plan-price"><strong>{formatPrice(p.price)}</strong> / month</span>
              <span className="plan-blurb">{p.blurb}</span>
              <ul>{p.features.map(f => <li key={f}>{f}</li>)}</ul>
              {tooSmall && <small>You have {tableCount} tables.</small>}
            </label>
          );
        })}
      </div>
      <div className="actions"><button>{submit}</button></div>
    </form>
  );
}
