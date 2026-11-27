import { NextResponse } from 'next/server';
import { rpcOne } from '@/lib/server/db';
import { parseAsOf } from '@/lib/format';

export async function GET(req: Request) {
  try {
    const asOf = parseAsOf(new URL(req.url).searchParams.get('asof') ?? undefined);
    return NextResponse.json({ review: await rpcOne('get_review_summary', { as_of: asOf }) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
