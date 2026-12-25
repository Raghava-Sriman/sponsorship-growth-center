// How a ranked action (get_top_actions) is worded and turned into tasks.
export const IMPACT_TEXT: Record<string, string> = { adds: 'added to the forecast', 'at risk': 'of forecast cash at risk', 'to collect': 'to collect' };
export const IMPACT_RULE: Record<string, string> = {
  adds: 'Cash before the fest the forecast would gain if these proposals went today: chance of closing x time left x typical value x chance of paying in time.',
  'at risk': 'Cash before the fest the forecast already counts from these deals. It is not extra money.',
  'to collect': 'Invoiced cash that is overdue or part paid, times the share usually collected (simulated payments).',
};

type Owner = { owner_id: string | null; owner_name: string | null; n: number; ids?: string[] };
type Action = Record<string, unknown>;

// One draft task per owner, so a grouped action still lands on individual people.
export function tasksFor(a: Action) {
  const owners = (Array.isArray(a.owners) && a.owners.length ? a.owners : [{ owner_id: a.owner_id, owner_name: a.owner_name, n: 1 }]) as Owner[];
  return owners.map((o) => ({
    title: String(a.title).replace(/\d+ /, `${o.n} `).replace(o.n === 1 ? /(brand|deal|negotiation|invoice)s\b/ : /$^/, '$1'),
    description: o.ids?.length ? `${String(a.detail)}. Records: ${o.ids.join(', ')}` : String(a.detail),
    owner_id: o.owner_id ?? undefined, owner_name: o.owner_name ?? undefined,
    initiative_id: (a.initiative_id as string) ?? undefined, due_date: a.due_date as string,
  }));
}
