import 'server-only';
import { rpc } from './db';
import { flagName } from '../labels';
import { addDays } from '../dates';
import { lakh, inr, istDate, isReviewMode } from '../format';

// The Copilot's buttons. Everything here is written by code from the SQL functions: no AI call, so it cannot invent a number.
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Entry = { id: string; name: string; note: string };
export type Draft = { title: string; description: string; owner_id?: string; owner_name?: string; due_date: string; related_brand_id?: string };
export type Answer = { title: string; lines: string[]; records: Entry[]; source: string[]; tasks?: Draft[]; message?: string };

const RED = ['stop', 'escalate', 'change'];

export async function options(asOf: string) {
  const [flags, idle, stale] = await Promise.all([
    rpc<R>('get_decision_flags', { as_of: asOf }), rpc<R>('list_idle_qualified', { as_of: asOf }), rpc<R>('list_stale_opportunities', { as_of: asOf, days: 14 }),
  ]);
  return {
    review: isReviewMode(asOf),
    flags: flags.filter((f) => RED.includes(f.flag)).map((f) => ({ key: String(f.key), name: flagName(f.key, f.bet), flag: String(f.flag) })),
    brands: [
      ...idle.filter((b) => b.kind === 'warm').map((b) => ({ id: String(b.brand_id), name: String(b.brand_name), why: 'no proposal yet' })),
      ...stale.map((o) => ({ id: String(o.brand_id), name: String(o.brand_name), why: `quiet for ${o.days_since_change} days` })),
    ],
  };
}

const brandEntries = (rows: R[]): Entry[] => rows.map((b) => ({ id: b.brand_id, name: b.brand_name, note: `qualified ${b.days_since_qualified} days ago, ${b.owner_name ?? 'no owner'}` }));
const dealEntries = (rows: R[]): Entry[] => rows.map((o) => ({ id: o.opportunity_id, name: o.opportunity_name, note: `${String(o.stage).replace(/_/g, ' ')}, ${o.days_since_change} days without change, ${o.owner_name ?? 'no owner'}` }));

async function behindFlag(key: string, asOf: string): Promise<{ records: Entry[]; fn: string }> {
  if (['seven_day', 'seven_day_coverage', 'idle_qualified'].includes(key)) return { records: brandEntries(await rpc<R>('list_idle_qualified', { as_of: asOf })), fn: 'list_idle_qualified' };
  if (['pace', 'cash_plan'].includes(key)) return { records: dealEntries(await rpc<R>('list_stale_opportunities', { as_of: asOf, days: 14 })), fn: 'list_stale_opportunities' };
  if (['payment_terms', 'payment_on_time'].includes(key)) {
    const rows = (await rpc<R>('list_payments', { as_of: asOf })).filter((p) => p.status !== 'received');
    return { fn: 'list_payments', records: rows.map((p) => ({ id: p.opportunity_id, name: p.opportunity_name, note: `${inr(p.invoice_amount_inr)} ${p.status} (simulated)` })) };
  }
  return { records: [], fn: '' };
}

export async function explainFlag(key: string, asOf: string): Promise<Answer> {
  const f = (await rpc<R>('get_decision_flags', { as_of: asOf })).find((r) => r.key === key);
  if (!f) throw new Error('No such flag on this date');
  const { records, fn } = await behindFlag(key, asOf);
  return {
    title: `${flagName(f.key, f.bet)}: ${f.flag}`,
    lines: [`Measured on ${istDate(asOf)}: ${f.metric}.`, `Needed: ${f.need}.`, `The rule: ${f.threshold}.`, `What the rule says to do: ${f.action}.`],
    records, source: ['get_decision_flags', fn].filter(Boolean),
  };
}

export async function followUp(brandId: string, asOf: string): Promise<Answer> {
  const c = (await rpc<R>('get_outreach_context', { p_brand: brandId, as_of: asOf }))[0];
  if (!c) throw new Error('No such brand in the data');
  const first = String(c.contact_name ?? '').split(' ')[0] || 'there';
  const open = c.deal_2025_stage && !['partner_confirmed', 'lost', 'withdrawn'].includes(c.deal_2025_stage);
  const message = [
    `Subject: CampusFest, 12–13 April: ${open ? 'next step' : 'a proposal'} for ${c.brand_name}`,
    '',
    `Hi ${first},`,
    '',
    open
      ? 'I am following up on our sponsorship conversation. The festival is on 12–13 April and we are closing partners now, so it would help to know where this stands on your side.'
      : `Thank you for your interest in CampusFest. I would like to send you a short sponsorship proposal; our ${c.suggested_tier} option is ${inr(c.tier_price_inr)}.`,
    '',
    'Could we speak for 20 minutes this week?',
    '',
    `Regards,`,
    String(c.owner_name ?? '[your name]'),
  ].join('\n');
  return {
    title: `Follow-up draft for ${c.brand_name}`,
    lines: [
      c.last_interaction_at ? `Last contact: ${String(c.last_interaction_type).replace(/_/g, ' ')} on ${istDate(String(c.last_interaction_at).slice(0, 10))}.` : 'No earlier contact is recorded.',
      `Suggested package: ${c.suggested_tier} [A] (${c.tier_basis}).`,
      'A draft only. Nothing is sent from this app: copy it into your own mail.',
    ],
    message,
    records: [{ id: c.brand_id, name: c.brand_name, note: `${c.industry}; contact ${c.contact_name ?? 'unknown'}; owner ${c.owner_name ?? 'none'}` }],
    source: ['get_outreach_context'],
    tasks: [{ title: `Send the follow-up to ${c.brand_name}`, description: message.slice(0, 1500), owner_id: c.owner_id ?? undefined, owner_name: c.owner_name ?? undefined, due_date: addDays(asOf, 3), related_brand_id: c.brand_id }],
  };
}

export async function whatIf(asOf: string, brands: number | null, delayDays: number, closeRate: number | null): Promise<Answer> {
  const r = (await rpc<R>('what_if_proposals', { as_of: asOf, p_brands: brands, p_delay_days: delayDays, p_rate: closeRate }))[0];
  const added = Number(r.added_cash_inr), now = Number(r.current_cash_inr);
  return {
    title: `If ${r.brands} of ${r.idle_total} waiting brands get a proposal on ${istDate(String(r.send_date).slice(0, 10))}`,
    lines: [
      `Forecast cash before the fest would go from ${lakh(now)} to ${lakh(now + added)}, a gain of ${lakh(added)}.`,
      `Assumes ${Math.round(Number(r.close_rate) * 100)}% of new proposals close [A], the past timing of wins, a typical deal value per industry, and the current payment terms (simulated payments).`,
    ],
    records: (r.records as R[]).map((b) => ({ id: b.id, name: b.name, note: `${inr(b.cash_inr)} expected, ${b.owner}` })),
    source: ['what_if_proposals'],
  };
}
