'use client';
import { DEFAULT_AS_OF, parseAsOf } from './format';

// Browser helper for the write API. Sends the as-of date from the URL so the edit log records it.
export async function act<T = Record<string, unknown>>(action: string, args: Record<string, unknown>, asOf?: string): Promise<T[]> {
  const date = asOf ?? (typeof window !== 'undefined' ? parseAsOf(new URLSearchParams(window.location.search).get('asof') ?? undefined) : DEFAULT_AS_OF);
  const res = await fetch('/api/actions', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, args, asOf: date }),
  });
  const j = await res.json();
  if (!res.ok || j.error) throw new Error(j.error || `HTTP ${res.status}`);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('sgc-action', { detail: { action, args, rows: j.rows } }));
  return j.rows as T[];
}

export { addDays, endOfDayIst } from './dates';
