// A restaurant's booking brand: the button on their website and the look of their booking page,
// pop-up and embedded form. Every colour the owner picks is adjusted so text stays readable.
import { UserError } from './errors.ts';

export const FONTS = { site: 'Igual ao meu site', modern: 'Moderna', classic: 'Clássica' } as const;
export const CORNERS = { square: 'Rectos', rounded: 'Arredondados', pill: 'Muito arredondados' } as const;
export const BACKGROUNDS = { light: 'Claro', warm: 'Creme', dark: 'Escuro' } as const;
export type Brand = { color: string; label: string; font: keyof typeof FONTS; corners: keyof typeof CORNERS; background: keyof typeof BACKGROUNDS };
export const BRAND_DEFAULTS: Brand = { color: '#3358ff', label: 'Reservar mesa', font: 'modern', corners: 'rounded', background: 'light' };

const PALETTES = {
  light: { surface: '#f6f7fb', card: '#ffffff', ink: '#202127', muted: '#6d7481', line: '#e5e8ef', field: '#d5dae3', green: '#12805c', greenBg: '#e7f6ef', amber: '#9a6100', amberBg: '#fff4dc', red: '#c4314b', redBg: '#fdecef' },
  warm: { surface: '#f4efe6', card: '#fffdf8', ink: '#2b2420', muted: '#76685b', line: '#e6dccb', field: '#d8cbb6', green: '#1f7a55', greenBg: '#e6f1e6', amber: '#8f5a00', amberBg: '#fbefd6', red: '#b3304a', redBg: '#f9e6e6' },
  dark: { surface: '#0d0e11', card: '#17181c', ink: '#f2f3f5', muted: '#a3a8b4', line: '#2c2e35', field: '#3a3d46', green: '#5fd3a0', greenBg: 'rgba(95,211,160,.12)', amber: '#f2b84b', amberBg: 'rgba(242,184,75,.13)', red: '#ff8fa0', redBg: 'rgba(255,143,160,.12)' },
};
const RADII = { square: { s: '2px', m: '4px', button: '2px' }, rounded: { s: '8px', m: '12px', button: '8px' }, pill: { s: '12px', m: '18px', button: '999px' } };
/** Fonts for the booking page (a separate page, so "same as my site" falls back to the modern pair). */
const PAGE_FONTS = {
  modern: { body: "'DM Sans', system-ui, sans-serif", display: "'Manrope', system-ui, sans-serif" },
  classic: { body: "Georgia, 'Times New Roman', serif", display: "Georgia, 'Times New Roman', serif" },
};
/** Fonts for the button on the restaurant's own site. */
const BUTTON_FONTS = { site: 'inherit', modern: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif", classic: "Georgia,'Times New Roman',serif" };

// ---------- colour maths ----------
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c: number[]) => '#' + c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map(v => v / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** Text colour for a button filled with `hex`. */
export const onColor = (hex: string) => contrast(hex, '#ffffff') >= contrast(hex, '#111111') ? '#ffffff' : '#111111';
/** The accent nudged towards black (light backgrounds) or white (dark ones) until it reads as text on `bg`. */
export function readableOn(accent: string, bg: string, min = 4.5) {
  const toward = luminance(bg) > 0.4 ? '#000000' : '#ffffff';
  for (let t = 0; t <= 1; t += 0.05) { const c = mix(accent, toward, t); if (contrast(c, bg) >= min) return c; }
  return toward;
}

// ---------- validation ----------
export function parseBrand(input: Partial<Record<keyof Brand, string>>): Brand {
  const color = (input.color ?? '').trim().toLowerCase();
  const label = (input.label ?? '').trim();
  if (!/^#[0-9a-f]{6}$/.test(color)) throw new UserError('Escolha uma cor válida (por exemplo #3358ff).');
  if (!label || label.length > 40) throw new UserError('Escreva o texto do botão (até 40 caracteres).');
  const pick = <T extends object>(options: T, value: string | undefined, name: string) => {
    if (!value || !(value in options)) throw new UserError(`Escolha uma opção válida para ${name}.`);
    return value as keyof T & string;
  };
  return { color, label, font: pick(FONTS, input.font, 'o tipo de letra'), corners: pick(CORNERS, input.corners, 'os cantos'), background: pick(BACKGROUNDS, input.background, 'o fundo') };
}
/** Values read back from the database fall back to defaults if anything is off. */
export function brandOf(r: { brand_color?: string; button_label?: string; brand_font?: string; brand_corners?: string; brand_background?: string }): Brand {
  try {
    return parseBrand({ color: r.brand_color, label: r.button_label, font: r.brand_font, corners: r.brand_corners, background: r.brand_background });
  } catch {
    return BRAND_DEFAULTS;
  }
}

// ---------- output ----------
/** CSS custom properties that re-theme the booking page, embed and pop-up. */
export function brandVars(b: Brand): Record<string, string> {
  const p = PALETTES[b.background], radius = RADII[b.corners], font = PAGE_FONTS[b.font === 'classic' ? 'classic' : 'modern'];
  const text = readableOn(b.color, p.card);
  return {
    '--accent': b.color, '--on-accent': onColor(b.color), '--accent-hover': mix(b.color, onColor(b.color) === '#ffffff' ? '#000000' : '#ffffff', 0.12),
    '--blue': text, '--blue-hover': readableOn(text, p.card, 7), '--blue-light': mix(b.color, p.card, 0.86),
    '--surface': p.surface, '--white': p.card, '--ink': p.ink, '--muted': p.muted, '--line': p.line, '--field': p.field,
    '--green': p.green, '--green-light': p.greenBg, '--amber': p.amber, '--amber-light': p.amberBg, '--red': p.red, '--red-light': p.redBg,
    '--radius-s': radius.s, '--radius-m': radius.m, '--radius-button': radius.button,
    '--font-body': font.body, '--font-display': font.display,
    'colorScheme': b.background === 'dark' ? 'dark' : 'light',
  };
}
export const pageBackground = (b: Brand) => PALETTES[b.background].surface;
export const cardBackground = (b: Brand) => PALETTES[b.background].card;

/** Inline style for the button pasted on the restaurant's site. */
export const buttonCss = (b: Brand) =>
  `display:inline-block;padding:14px 26px;border:0;border-radius:${RADII[b.corners].button};background:${b.color};color:${onColor(b.color)};` +
  `font-family:${BUTTON_FONTS[b.font]};font-size:16px;font-weight:600;line-height:1.2;text-decoration:none;cursor:pointer`;

/** What widget.js needs to restyle the button and draw the pop-up. Public data only. */
export const widgetConfig = (b: Brand) => ({
  label: b.label, css: buttonCss(b), popup: { background: cardBackground(b), radius: RADII[b.corners].m, ink: PALETTES[b.background].ink, close: mix(cardBackground(b), PALETTES[b.background].ink, 0.08) },
});
