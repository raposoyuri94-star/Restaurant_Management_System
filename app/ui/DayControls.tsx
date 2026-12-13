'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useTransition } from 'react';

/** Date and time pickers for the day screen: changing one opens that day or time straight away, with no extra button. */
function useJump() {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const jump = (field: 'date' | 'time', value: string) => {
    if (!value) return;
    const next = new URLSearchParams(params);
    next.set(field, value);
    next.delete('q');
    startTransition(() => router.push('/dashboard?' + next));
  };
  return { jump, pending };
}

export function DateJump({ date }: { date: string }) {
  const { jump, pending } = useJump();
  return (
    <label className="date-jump">
      <span className="sr-only">Escolher dia</span>
      <input type="date" defaultValue={date} key={date} aria-busy={pending} onChange={(e) => jump('date', e.target.value)} />
    </label>
  );
}

export function TimeJump({ time, times }: { time: string; times: string[] }) {
  const { jump, pending } = useJump();
  return (
    <label className="time-jump">
      <span>às</span>
      <select aria-label="Ver mesas às" defaultValue={time} key={time} aria-busy={pending} onChange={(e) => jump('time', e.target.value)}>
        {(times.includes(time) ? times : [time, ...times]).map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
    </label>
  );
}

/** Keeps the "⋯" booking menus tidy: only one open at a time, and a tap outside or Escape closes it. */
export function MenuCloser() {
  useEffect(() => {
    const menus = () => [...document.querySelectorAll<HTMLDetailsElement>('details.booking-more[open]')];
    const onClick = (event: MouseEvent) => {
      for (const menu of menus()) if (!menu.contains(event.target as Node)) menu.open = false;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      for (const menu of menus()) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    };
    // An opened menu near the bottom of a phone screen would sit behind the bottom bar: bring it into view.
    const onToggle = (event: Event) => {
      const menu = event.target as HTMLElement;
      if (menu instanceof HTMLDetailsElement && menu.matches('.booking-more') && menu.open) {
        menu.querySelector('.booking-menu')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('toggle', onToggle, true);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('toggle', onToggle, true);
    };
  }, []);
  return null;
}
