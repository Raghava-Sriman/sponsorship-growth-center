import { NextResponse } from 'next/server';
import { rpc } from '@/lib/server/db';
import { parseAsOf } from '@/lib/format';
import { writeBlock } from '@/lib/server/guard';

// Weekly loop checklist (sql/09_ops.sql). GET ?asof=YYYY-MM-DD -> the five steps with their items for that week.
// POST { asof, step, item } records a user event (viewed pace and cash, opened a red flag, chose actions, compared last week).
const STEPS = ['Measure', 'Diagnose', 'Decide', 'Verify'];

export async function GET(req: Request) {
  try {
    const week = parseAsOf(new URL(req.url).searchParams.get('asof') ?? undefined);
    return NextResponse.json({ week, steps: await rpc('get_loop_status', { p_week: week }) }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const blocked = writeBlock('loop_mark');
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
    const b = await req.json();
    const week = parseAsOf(typeof b?.asof === 'string' ? b.asof : undefined);
    const step = String(b?.step ?? '');
    const item = String(b?.item ?? '').slice(0, 80);
    if (!STEPS.includes(step) || !/^[a-z0-9_:-]+$/i.test(item)) return NextResponse.json({ error: 'bad step or item' }, { status: 400 });
    await rpc('loop_mark', { p_week: week, p_step: step, p_item: item });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
