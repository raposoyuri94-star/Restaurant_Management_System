'use client';
import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { Menu, MenuItem } from '../../lib/menu';
import { saveMenuAction } from '../dashboard/menu/actions';

function SaveButtons() {
  const { pending } = useFormStatus();
  return <div className="actions"><button type="submit" name="intent" value="draft" className="secondary" disabled={pending}>Guardar rascunho</button><button type="submit" name="intent" value="publish" disabled={pending}>{pending ? 'A guardar…' : 'Publicar menu'}</button></div>;
}

export function MenuEditor({ initial, revision, published }: { initial: Menu; revision: number; published: boolean }) {
  const [menu, setMenu] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [result, action] = useActionState(saveMenuAction, { error: '' });
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  // Dishes added in this visit stay open while they are filled in; typing the name must not fold the form away.
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const update = (next: Menu) => { setMenu(next); setDirty(true); };
  const changeItem = (categoryId: string, itemId: string, changes: Partial<MenuItem>) => update({ categories: menu.categories.map(c => c.id === categoryId ? { ...c, items: c.items.map(i => i.id === itemId ? { ...i, ...changes } : i) } : c) });
  const move = (index: number, delta: number) => { const categories = [...menu.categories]; [categories[index], categories[index + delta]] = [categories[index + delta], categories[index]]; update({ categories }); };
  return <form action={action} className="menu-editor" onInvalidCapture={event => { const details = (event.target as HTMLElement).closest('details'); if (details) details.open = true; }}>
    {result.error && <p role="alert" className="notice error">{result.error} As suas alterações continuam neste formulário.</p>}
    <input type="hidden" name="revision" value={revision} /><input type="hidden" name="menu" value={JSON.stringify(menu)} />
    <section className="panel menu-publish"><div><strong>{dirty ? 'Alterações por guardar' : published ? 'Menu publicado no site' : 'Menu ainda não publicado'}</strong><p className="subtle">Preços em MT. Os pratos indisponíveis ficam ocultos no site após publicar.</p></div><SaveButtons /></section>
    {!menu.categories.length && <section className="panel empty"><h2>Comece pela primeira categoria</h2><p>Por exemplo: pequeno-almoço, pratos principais ou bebidas.</p></section>}
    {menu.categories.map((category, index) => <section className="panel menu-category-editor" key={category.id}>
      <div className="menu-category-heading"><label>Nome da categoria<input value={category.name} required maxLength={80} onChange={e => update({ categories: menu.categories.map(c => c.id === category.id ? { ...c, name: e.target.value } : c) })} /></label><div className="actions">
        <button type="button" className="secondary small" aria-label={`Subir ${category.name}`} disabled={!index} onClick={() => move(index, -1)}>Subir</button><button type="button" className="secondary small" aria-label={`Descer ${category.name}`} disabled={index === menu.categories.length - 1} onClick={() => move(index, 1)}>Descer</button>
        <button type="button" className="secondary small" onClick={() => { if (window.confirm(`Remover a categoria “${category.name}” e os seus pratos do rascunho?`)) update({ categories: menu.categories.filter(c => c.id !== category.id) }); }}>Remover categoria</button></div></div>
      <p className="fine">{category.items.length} {category.items.length === 1 ? 'prato' : 'pratos'}</p>
      {category.items.map(item => <details className="menu-item-editor" key={item.id} open={fresh.has(item.id) || undefined}>
        <summary><strong>{item.name || 'Novo prato'}</strong><span>{Number.isFinite(item.price) ? item.price.toLocaleString('pt-MZ') + ' MT' : 'Preço por definir'} · {item.available ? 'Disponível' : 'Indisponível'}</span></summary>
        <div className="stack"><div className="form-row"><label>Nome do prato<input value={item.name} required maxLength={120} onChange={e => changeItem(category.id, item.id, { name: e.target.value })} /></label><label>Preço (MT)<input type="number" min="0" max="1000000" step="0.01" required value={Number.isFinite(item.price) ? item.price : ''} onChange={e => changeItem(category.id, item.id, { price: e.target.value === '' ? NaN : Number(e.target.value) })} /></label></div>
        <label>Descrição<textarea value={item.description} maxLength={1000} rows={2} onChange={e => changeItem(category.id, item.id, { description: e.target.value })} /></label>
        <div className="form-row"><label>Subgrupo (opcional)<input value={item.group} maxLength={80} placeholder="Por exemplo: cafés quentes" onChange={e => changeItem(category.id, item.id, { group: e.target.value })} /></label><label>Disponibilidade<select value={item.available ? 'yes' : 'no'} onChange={e => changeItem(category.id, item.id, { available: e.target.value === 'yes' })}><option value="yes">Disponível</option><option value="no">Indisponível</option></select></label></div>
        <div><button type="button" className="secondary small" onClick={() => { if (window.confirm(`Remover “${item.name || 'este prato'}” do rascunho?`)) update({ categories: menu.categories.map(c => c.id === category.id ? { ...c, items: c.items.filter(i => i.id !== item.id) } : c) }); }}>Remover prato</button></div></div>
      </details>)}
      <button type="button" className="secondary" onClick={() => { const id = crypto.randomUUID(); setFresh(new Set(fresh).add(id)); update({ categories: menu.categories.map(c => c.id === category.id ? { ...c, items: [...c.items, { id, name: '', description: '', price: 0, available: true, group: '' }] } : c) }); }}>Adicionar prato</button>
    </section>)}
    <div className="actions"><button type="button" className="secondary" disabled={menu.categories.length >= 30} onClick={() => update({ categories: [...menu.categories, { id: crypto.randomUUID(), name: '', items: [] }] })}>Adicionar categoria</button></div>
  </form>;
}
