import { NextResponse } from 'next/server';
import { rpc } from '@/lib/server/db';

// Daily Vercel cron (vercel.json): one cheap query so the free Supabase project is never idle long enough to pause.
// If CRON_SECRET is set, Vercel sends it as a Bearer token and other callers are rejected.
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  try {
    const [t] = await rpc('get_targets', { as_of: '2025-03-15' });
    return NextResponse.json({ ok: true, at: new Date().toISOString(), check: t });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
