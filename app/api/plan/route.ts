import { NextResponse } from 'next/server';
import { rpc } from '@/lib/server/db';

// What-if: run the 2026 model with overrides (nothing is saved). GET /api/plan?close_rate_existing=0.6
const ALLOWED = new Set(['warm_brands_base', 'warm_brands_stretch', 'qualified_rate', 'q_to_opp_plan', 'close_rate_existing', 'close_rate_new',
  'withdrawal_rate', 'cash_share', 'avg_cash_deal', 'inbound_brands_stretch', 'inbound_qualify_rate', 'tier_gold_share', 'tier_gold_uplift',
  'prefest_collection_base', 'prefest_collection_stretch']);

export async function GET(req: Request) {
  try {
    const overrides: Record<string, number> = {};
    new URL(req.url).searchParams.forEach((v, k) => { if (ALLOWED.has(k) && Number.isFinite(Number(v))) overrides[k] = Number(v); });
    return NextResponse.json({ overrides, rows: await rpc('plan_2026', { p_overrides: overrides }) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
