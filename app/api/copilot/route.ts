import { NextResponse } from 'next/server';
import { parseAsOf } from '@/lib/format';
import { explainFlag, followUp, options, whatIf } from '@/lib/server/copilot';
import { clientIp } from '@/lib/server/guard';
import { ipKey } from '@/lib/server/integrity';
import { take } from '@/lib/server/limit';

const HOURLY_LIMIT = 200;
const fail = (e: unknown, status = 400) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });
const within = (v: unknown, lo: number, hi: number) => (v === null || v === undefined || v === '' ? null : Math.min(hi, Math.max(lo, Number(v) || 0)));

export async function GET(req: Request) {
  try { return NextResponse.json(await options(parseAsOf(new URL(req.url).searchParams.get('asof') ?? undefined)), { headers: { 'cache-control': 'no-store' } }); }
  catch (e) { return fail(e, 500); }
}

// Read-only: nothing is saved here. A task from an answer is saved only when the visitor confirms it (/api/actions).
export async function POST(req: Request) {
  try {
    const text = await req.text();
    if (text.length > 2000) return fail('Request too large', 413);
    const b = JSON.parse(text);
    if (await take(ipKey(clientIp(req.headers)) + '-c') > HOURLY_LIMIT) return fail('Too many requests this hour. Try again later.', 429);
    const asOf = parseAsOf(typeof b.asOf === 'string' ? b.asOf : undefined);
    if (b.action === 'explain_flag') return NextResponse.json(await explainFlag(String(b.key), asOf));
    if (b.action === 'follow_up') return NextResponse.json(await followUp(String(b.brand).slice(0, 40), asOf));
    if (b.action === 'what_if') return NextResponse.json(await whatIf(asOf, within(b.brands, 0, 1000), within(b.delay, 0, 60) ?? 0, within(b.closeRate, 0, 1)));
    return fail('Unknown action');
  } catch (e) { return fail(e); }
}
