// Display formatting only. No metric arithmetic happens here: values arrive computed from SQL functions.

// The cash definition (deck), word for word, used on home, Collections, Plan, Results, About, the README and the Copilot prompt.
export const CASH_DEFINITION = 'Money received before the fest starts. Excludes in-kind and unpaid; gross, with TDS tracked separately.';
export const DEFAULT_AS_OF = '2025-03-15'; // start of the revised target plan (settings.default_as_of)
export const REVIEW_AFTER = '2025-04-13'; // event end: later dates are review mode (results only)
export const isReviewMode = (asOf: string) => asOf > REVIEW_AFTER;
export const DATA_LABEL = 'CampusFest 2025 (history)';

export function parseAsOf(v: string | string[] | undefined): string {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : DEFAULT_AS_OF;
}

const inrFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export function inr(v: unknown): string {
  if (v === null || v === undefined || v === '') return '–';
  return '₹' + inrFmt.format(Number(v));
}
// Unit conversion to lakh for display (1 lakh = 1,00,000)
export function lakh(v: unknown, digits = 1): string {
  if (v === null || v === undefined || v === '') return '–';
  // Round half up from the rupee amount, as the SQL to_char does. (3.15).toFixed(1) gives "3.1"; the database says "3.2".
  const scale = 10 ** digits;
  const x = Number(v);
  return '₹' + ((Math.sign(x) * Math.round((Math.abs(x) * scale) / 100000)) / scale).toFixed(digits) + 'L';
}
export function n(v: unknown): string {
  if (v === null || v === undefined || v === '') return '–';
  return inrFmt.format(Number(v));
}
export function pct(v: unknown, digits = 0): string {
  if (v === null || v === undefined || v === '') return '–';
  return (Number(v) * 100).toFixed(digits) + '%';
}
export function istDate(v: unknown): string {
  if (!v) return '–';
  const s = String(v);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00+05:30') : new Date(s);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
export function istDateTime(v: unknown): string {
  if (!v) return '–';
  return new Date(String(v)).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata',
  });
}
export function label(s: unknown): string {
  return String(s ?? '').replace(/_/g, ' ');
}
export function withAsOf(href: string, asOf: string): string {
  if (asOf === DEFAULT_AS_OF) return href;
  return href + (href.includes('?') ? '&' : '?') + 'asof=' + asOf;
}
