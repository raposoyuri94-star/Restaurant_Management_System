// Placeholder prices in MZN (meticais), matching the Nexzo agency site. Update here when pricing is decided.
export const plans = [
  { id: 'starter', name: 'Starter', price: 3500, tables: 10, blurb: 'For cafés and small dining rooms.', features: ['Up to 10 tables', 'Online booking page', 'Website booking widget', 'Reservation dashboard'] },
  { id: 'growth', name: 'Growth', price: 6500, tables: 30, blurb: 'For busy restaurants with a full floor.', features: ['Up to 30 tables', 'Everything in Starter', 'Table assignment and no-show tracking', 'Priority support from Nexzo'] },
  { id: 'pro', name: 'Pro', price: 10000, tables: 100, blurb: 'For large venues and multiple rooms.', features: ['Up to 100 tables', 'Everything in Growth', 'Onboarding call with Nexzo', 'Custom booking-widget styling'] },
] as const;

export type Plan = typeof plans[number];
export const planById = (id: string | undefined | null): Plan | undefined => plans.find(p => p.id === id);
export const formatPrice = (amount: number) => `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} MT`;
