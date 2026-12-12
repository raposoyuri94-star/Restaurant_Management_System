/** Display labels only: database values, form values and URLs remain stable. */
export const subscriptionLabel = (status?: string | null) => ({
  active: 'Activa', inactive: 'Inactiva', past_due: 'Em atraso', cancelled: 'Cancelada',
}[status ?? 'inactive'] ?? 'Estado desconhecido');

export const accountLabel = (status: string) => status === 'active' ? 'Activa' : 'Suspensa';
export const notificationLabel = (status: string) => ({
  queued: 'na fila', sent: 'enviado', failed: 'falhou',
}[status] ?? 'pendente');
export const onboardingLabel = (step: string) => ({
  profile: 'Perfil', setup: 'Horários e mesas', plan: 'Plano', activate: 'Activação', done: 'Concluída',
}[step] ?? 'Configuração');

export const activityGroups: Record<string, string> = {
  restaurant: 'Restaurantes', subscription: 'Subscrições', reservation: 'Reservas', table: 'Mesas',
};
const events: Record<string, string> = {
  'restaurant.signed_up': 'Restaurante registado', 'restaurant.profile_updated': 'Perfil actualizado',
  'restaurant.setup_updated': 'Configuração actualizada', 'restaurant.brand_updated': 'Botão e página de reservas personalizados', 'restaurant.suspended': 'Restaurante suspenso',
  'restaurant.reactivated': 'Restaurante reactivado', 'subscription.plan_chosen': 'Plano escolhido',
  'subscription.plan_changed': 'Plano alterado', 'subscription.active': 'Subscrição activa',
  'subscription.inactive': 'Subscrição inactiva', 'subscription.past_due': 'Subscrição em atraso',
  'subscription.cancelled': 'Subscrição cancelada', 'subscription.payment_recorded': 'Pagamento registado', 'reservation.created': 'Reserva criada',
  'reservation.table_assigned': 'Mesa atribuída', 'reservation.seated': 'Clientes sentados',
  'reservation.completed': 'Visita concluída', 'reservation.cancelled': 'Reserva cancelada',
  'reservation.no_show': 'Falta registada', 'table.added': 'Mesa adicionada', 'table.removed': 'Mesa removida',
  'table.online': 'Mesa disponível online', 'table.offline': 'Mesa fora das reservas online',
  'table.blocked': 'Mesa bloqueada', 'table.unblocked': 'Mesa desbloqueada',
};
export const activityLabel = (event: string) => events[event] ?? 'Actividade registada';
