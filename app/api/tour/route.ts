import { NextResponse } from 'next/server';
import { rpc } from '@/lib/server/db';
import { parseAsOf } from '@/lib/format';

// The figures the guided tour shows, from the same functions as the pages (so they follow the visitor's own edits).
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function GET(req: Request) {
  try {
    const asOf = parseAsOf(new URL(req.url).searchParams.get('asof') ?? undefined);
    const [[t], [fc], plan, actions] = await Promise.all([
      rpc<R>('get_targets', { as_of: asOf }), rpc<R>('get_forecast', { as_of: asOf }),
      rpc<R>('get_rebalance_plan', { as_of: asOf }), rpc<R>('get_top_actions', { as_of: asOf }),
    ]);
    const idle = actions.find((a) => a.kind === 'idle');
    return NextResponse.json({
      as_of: asOf, signed: Number(t.partnerships_actual), goal: Number(t.partnerships_goal),
      days_left: Math.max(0, Math.round((Date.parse('2025-04-12') - Date.parse(asOf)) / 86_400_000)),
      forecast_deals: Number(fc.projected_confirmed), forecast_cash: Number(fc.projected_cash_before_event_inr),
      idle: plan.map((r) => ({ brand_id: r.brand_id, owner_id: r.suggested_owner_id })),
      idle_value: idle ? Number(idle.expected_cash_inr) : null,
    }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
