import { NextResponse } from 'next/server';
import { rpc } from '@/lib/server/db';
import { parseAsOf } from '@/lib/format';

// Read-only: the 7-day rule's auto-assignment of idle qualified brands (GET /api/rebalance?asof=2025-03-15&kind=warm).
export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const kind = ['warm', 'cold', 'all'].includes(u.searchParams.get('kind') ?? '') ? u.searchParams.get('kind') : 'warm';
    const rows = await rpc('get_rebalance_plan', { as_of: parseAsOf(u.searchParams.get('asof') ?? undefined), p_kind: kind });
    return NextResponse.json({ rows });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
