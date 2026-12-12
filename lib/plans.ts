// Placeholder prices in MZN (meticais), matching the Nexzo agency site. Update here when pricing is decided.
export const plans = [
  { id: 'starter', name: 'Inicial', price: 3500, tables: 10, blurb: 'Para cafés e pequenas salas.', features: ['Até 10 mesas', 'Página de reservas online', 'Formulário de reservas para o site', 'Painel de reservas'] },
  { id: 'growth', name: 'Crescimento', price: 6500, tables: 30, blurb: 'Para restaurantes com grande movimento.', features: ['Até 30 mesas', 'Tudo do plano Inicial', 'Atribuição de mesas e registo de faltas', 'Apoio prioritário da Nexzo'] },
  { id: 'pro', name: 'Pro', price: 10000, tables: 100, blurb: 'Para espaços grandes com várias salas.', features: ['Até 100 mesas', 'Tudo do plano Crescimento', 'Chamada de configuração com a Nexzo', 'Personalização visual do formulário de reservas'] },
] as const;

export type Plan = typeof plans[number];
export const planById = (id: string | undefined | null): Plan | undefined => plans.find(p => p.id === id);
export const formatPrice = (amount: number) => `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} MT`;
