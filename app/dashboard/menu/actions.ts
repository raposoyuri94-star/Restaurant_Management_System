'use server';
import { redirect } from 'next/navigation';
import { requireRestaurant } from '../../../lib/auth';
import { database, message, UserError } from '../../../lib/db';
import { saveMenu } from '../../../lib/menu';

export async function saveMenuAction(form: FormData) {
  const restaurant = await requireRestaurant();
  let target = '/dashboard/menu?saved=1';
  try {
    const raw = String(form.get('menu') ?? '');
    if (Buffer.byteLength(raw) > 500000) throw new UserError('O menu é demasiado grande.');
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new UserError('Não foi possível ler o menu. Recarregue a página.'); }
    const publish = form.get('intent') === 'publish';
    await saveMenu(database(), restaurant.id, input, Number(form.get('revision')), publish, restaurant.email);
    target = '/dashboard/menu?saved=' + (publish ? 'published' : 'draft');
  } catch (error) {
    target = '/dashboard/menu?error=' + encodeURIComponent(message(error, 'Não foi possível guardar o menu.'));
  }
  redirect(target);
}
