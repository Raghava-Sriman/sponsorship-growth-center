// Shared (server + client) date helpers for UI defaults. Not used for metrics.
export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// End of the selected as-of day in IST, used as the default effective time for history inserts.
export function endOfDayIst(date: string): string {
  return `${date}T23:59:00+05:30`;
}
