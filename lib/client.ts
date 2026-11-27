'use client';
// Browser helper for the write API.
export async function act<T = Record<string, unknown>>(action: string, args: Record<string, unknown>): Promise<T[]> {
  const res = await fetch('/api/actions', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, args }),
  });
  const j = await res.json();
  if (!res.ok || j.error) throw new Error(j.error || `HTTP ${res.status}`);
  return j.rows as T[];
}

export { addDays, endOfDayIst } from './dates';
