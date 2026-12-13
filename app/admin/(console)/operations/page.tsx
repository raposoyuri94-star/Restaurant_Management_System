import { requireAdmin } from '../../../../lib/auth';
import { database } from '../../../../lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Estado do serviço' };
export default async function Operations() {
  await requireAdmin();
  const db = database();
  const now = Date.now();
  const summary = await db.prepare(`SELECT
    (SELECT count(*) FROM reservations WHERE created_at>=?) AS bookings,
    (SELECT count(*) FROM notifications WHERE status='sent' AND sent_at>=?) AS sent,
    (SELECT count(*) FROM notifications WHERE status='failed') AS failed,
    (SELECT count(*) FROM notifications WHERE status='queued' AND created_at<?) AS overdue,
    (SELECT count(*) FROM notifications WHERE status='sending' AND claimed_at<?) AS interrupted`).get(now - 86400000, now - 86400000, now - 300000, now - 600000);
  const restaurants = await db.prepare(`SELECT r.name,r.slug,
    (SELECT count(*) FROM reservations v WHERE v.restaurant_id=r.id AND v.created_at>=?) AS bookings,
    (SELECT count(*) FROM notifications n WHERE n.restaurant_id=r.id AND (n.status='failed' OR (n.status='queued' AND n.created_at<?))) AS email_alerts,
    m.published_at FROM restaurants r LEFT JOIN restaurant_menus m ON m.restaurant_id=r.id ORDER BY r.name`).all(now - 86400000, now - 300000);
  const problems = Number(summary?.failed) + Number(summary?.overdue) + Number(summary?.interrupted);
  return <main className="dashboard">
    <header className="page-header"><div><p className="eyebrow">Acompanhamento do piloto</p><h1>Estado do serviço</h1><p className="subtle">Últimas 24 horas. Actualize a página para consultar os dados mais recentes.</p></div></header>
    <p className={'notice ' + (problems ? 'warning' : 'success')}>{problems ? `${problems} emails precisam de verificação. Consulte os registos no Resend.` : 'Base de dados disponível. Sem emails atrasados ou com falha.'}</p>
    <section className="stats"><div><span>Reservas</span><strong>{Number(summary?.bookings)}</strong></div><div><span>Emails enviados</span><strong>{Number(summary?.sent)}</strong></div><div><span>Emails com falha</span><strong>{Number(summary?.failed)}</strong></div><div><span>Emails atrasados</span><strong>{Number(summary?.overdue) + Number(summary?.interrupted)}</strong></div></section>
    <section className="panel"><h2>Restaurantes acompanhados</h2>{restaurants.length ? restaurants.map(r => <div className="panel" key={String(r.slug)}><h3>{String(r.name)}</h3><p>{Number(r.bookings)} reservas nas últimas 24 horas. {Number(r.email_alerts)} alertas de email.</p><p className="subtle">Menu: {r.published_at ? 'publicado' : 'ainda não publicado'}.</p></div>) : <p>Sem restaurantes. Comece por um restaurante piloto.</p>}</section>
    <section className="panel"><h2>Cópias de segurança</h2><p>O estado das cópias locais não é acessível ao servidor. Verifique o relatório de restauro e a janela de recuperação na consola Neon antes de aceitar clientes.</p></section>
  </main>;
}
