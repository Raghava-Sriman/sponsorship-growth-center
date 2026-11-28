import { NextResponse } from 'next/server';
import { rpc } from '@/lib/server/db';
import { parseAsOf } from '@/lib/format';

// "You should see" values for the guided tour, computed from the live data (so they stay right after edits and resets).
// All reads go through the cached rpc(), so this costs one round of queries per data version.
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const inr = (v: unknown) => '₹' + new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Number(v ?? 0));
const lakh = (v: unknown) => `₹${(Number(v ?? 0) / 100000).toFixed(1)}L`;

export async function GET(req: Request) {
  const t0 = Date.now();
  try {
    const asOf = parseAsOf(new URL(req.url).searchParams.get('asof') ?? undefined);
    const [t, pace, cash, fc, sd, load, rebal, opps, funnel, warm, cold, plan, plan40, sugg, dl, pays] = await Promise.all([
      rpc<R>('get_targets', { as_of: asOf }), rpc<R>('get_pace', { as_of: asOf }), rpc<R>('get_cash_position', { as_of: asOf }),
      rpc<R>('get_forecast', { as_of: asOf }), rpc<R>('get_seven_day_rule', { as_of: asOf }), rpc<R>('get_owner_workload', { as_of: asOf }),
      rpc<R>('get_rebalance_plan', { as_of: asOf }), rpc<R>('opportunities_asof', { as_of: asOf }), rpc<R>('get_funnel', { as_of: asOf }),
      rpc<R>('get_funnel', { as_of: asOf, p_kind: 'warm' }), rpc<R>('get_funnel', { as_of: asOf, p_kind: 'cold' }),
      rpc<R>('plan_scenarios'), rpc<R>('plan_scenarios', { p_overrides: { close_rate_base: 0.4 } }),
      rpc<R>('get_todo_suggestions', { as_of: asOf, p_owner_id: 'T02' }), rpc<R>('get_deadlines', { as_of: asOf }), rpc<R>('list_payments', { as_of: asOf }),
    ]);
    const flags = (await rpc<R>('get_decision_flags', { as_of: asOf })).filter((r) => !r.review_mode && ['stop', 'escalate', 'change'].includes(r.flag));
    const total = load.reduce((n, r) => n + Number(r.brands_owned ?? 0), 0);
    const kabir = load.find((r) => r.owner_id === 'T02') ?? {};
    const split: Record<string, number> = {};
    for (const r of rebal) split[String(r.suggested_owner_name).split(' ')[0]] = (split[String(r.suggested_owner_name).split(' ')[0]] ?? 0) + 1;
    const o32 = opps.find((o) => o.opportunity_id === 'O032') ?? {};
    const fresh = [...rebal].sort((a, b) => Number(a.days_waiting) - Number(b.days_waiting))[0];
    const sc = (name: string) => plan.find((p) => p.scenario === name) ?? {};
    const meeraRed = dl.filter((d) => d.owner_id === 'T03' && d.is_red);
    const due = pays.find((p) => p.status !== 'received' && p.due_date <= asOf) ?? pays.find((p) => p.status !== 'received');
    const facts = {
      as_of: asOf,
      confirmed: Number(t[0]?.partnerships_actual), goal: Number(t[0]?.partnerships_goal), plan_name: t[0]?.target_version,
      pace_pct: Math.round(Number(pace[0]?.pace_ratio ?? 0) * 100), pace_needed: Number(pace[0]?.pace_needed ?? 0).toFixed(1),
      cash_received: inr(cash[0]?.received_before_event_inr), cash_due: inr(cash[0]?.due_before_event_inr), signed_cash: inr(cash[0]?.signed_cash_inr),
      forecast: Number(fc[0]?.projected_confirmed), coverage_pct: Math.round(Number(fc[0]?.coverage ?? 0) * 100),
      seven_day: `${sd[0]?.proposed_within} of ${sd[0]?.cohort}`, idle_warm: Number(sd[0]?.idle_warm ?? rebal.length),
      kabir_brands: Number(kabir.brands_owned ?? 0), kabir_open: Number(kabir.open_opportunities ?? 0), total_brands: total,
      rebalance: split, rebalance_text: Object.entries(split).map(([k, v]) => `${k} ${v}`).join(' / '),
      o032: { name: o32.opportunity_name ?? 'Cedar Learning festival partnership', stage: o32.stage ?? '–' },
      confirmed_value: lakh(funnel[0]?.confirmed_value_inr), opportunities: Number(funnel[0]?.opportunities ?? 0),
      warm_confirmed: `${warm[0]?.confirmed} of ${warm[0]?.opportunities}`, cold_confirmed: `${cold[0]?.confirmed} of ${cold[0]?.opportunities}`,
      warm_value: lakh(warm[0]?.confirmed_value_inr), cold_value: lakh(cold[0]?.confirmed_value_inr),
      plan: { y2025: Number(sc('2025').collected_lakh), low: Number(sc('Low').collected_lakh), base: Number(sc('Base').collected_lakh), stretch: Number(sc('Stretch').collected_lakh),
        base_at_40: Number(plan40.find((p) => p.scenario === 'Base')?.collected_lakh) },
      fresh: fresh ? { brand_id: fresh.brand_id, brand_name: fresh.brand_name, days_waiting: fresh.days_waiting, owner_id: fresh.suggested_owner_id } : null,
      red_flags: flags.map((r) => r.key), red_flags_text: flags.map((r) => `${r.bet} (${r.flag})`).join('; '),
      kabir_todos: sugg.length, kabir_first_todo: sugg[0]?.title ?? null,
      kabir_todo_keys: sugg[0] ? { rule_key: sugg[0].rule_key, ref_id: sugg[0].ref_id, owner_id: sugg[0].owner_id } : null,
      meera_red: meeraRed.length, meera_first_red: meeraRed[0]?.opportunity_name ?? null,
      invoice: due ? { id: due.id, brand: due.brand_name, amount: inr(due.invoice_amount_inr), due: due.due_date, status: due.status } : null,
    };
    return NextResponse.json(facts, { headers: { 'Server-Timing': `tour;dur=${Date.now() - t0}` } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
