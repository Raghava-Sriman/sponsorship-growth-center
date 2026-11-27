import { NextResponse } from 'next/server';
import { rpc } from '@/lib/server/db';

// What-if: run the 2026 model (v5) with overrides (nothing is saved). GET /api/plan?close_rate_base=0.4
const PLAN_OVERRIDE_KEYS = ['warm_brands_base', 'warm_brands_stretch', 'qualified_rate', 'q_to_opp_plan', 'close_rate_existing', 'close_rate_new',
  'close_rate_low', 'close_rate_base', 'withdrawal_rate', 'cash_share', 'avg_cash_deal', 'inbound_brands_stretch', 'inbound_qualify_rate',
  'addon_attach_rate', 'addon_price', 'prefest_collection_low', 'prefest_collection_base', 'prefest_collection_stretch', 'inventory_slots',
  'team_people', 'team_hours_per_week'];
const ALLOWED = new Set(PLAN_OVERRIDE_KEYS);

export async function GET(req: Request) {
  try {
    const overrides: Record<string, number> = {};
    new URL(req.url).searchParams.forEach((v, k) => { if (ALLOWED.has(k) && Number.isFinite(Number(v))) overrides[k] = Number(v); });
    const [scenarios, rows] = await Promise.all([rpc('plan_scenarios', { p_overrides: overrides }), rpc('plan_2026', { p_overrides: overrides })]);
    return NextResponse.json({ overrides, scenarios, rows });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
