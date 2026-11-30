import type { Minor } from './money';

/** Keep what someone types in an amount box: digits, one decimal point, at most 2 decimals. */
export function cleanAmount(raw: string): string {
  let v = raw.replace(/[^\d.]/g, '');
  const i = v.indexOf('.');
  if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, 2);
  const [w, d] = v.split('.');
  const whole = (w || '').replace(/^0+(?=\d)/, '').slice(0, 10);
  return d === undefined ? whole : `${whole || '0'}.${d}`;
}

/** Show it with thousands separators while typing ("12500.5" -> "12,500.5"). */
export function groupAmount(v: string): string {
  if (!v) return '';
  const [w, d] = v.split('.');
  const g = (w || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return d === undefined ? g : `${g}.${d}`;
}

/** Exact minor units from the typed text, without floating point. Null when empty or not a number. */
export function toMinorExact(v: string): Minor | null {
  if (!/^\d+(\.\d{0,2})?$/.test(v)) return null;
  const [w, d = ''] = v.split('.');
  const minor = Number(w) * 100 + Number((d + '00').slice(0, 2));
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Minor units back into the box ("300000" -> "3000", "299999" -> "2999.99"). */
export function fromMinor(m: Minor): string {
  const w = Math.floor(m / 100);
  const c = m % 100;
  return c ? `${w}.${String(c).padStart(2, '0')}` : String(w);
}
