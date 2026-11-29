import { NextResponse } from 'next/server';
import { chat } from '@/lib/server/chat';

export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const message = typeof body?.message === 'string' ? body.message.slice(0, 4000) : '';
    if (!message.trim()) return NextResponse.json({ error: 'message is required' }, { status: 400 });
    // A random per-browser session id (no personal data) for the per-visitor AI limit.
    const cookie = req.headers.get('cookie') ?? '';
    let sid = (cookie.match(/(?:^|; )sgc_sid=([a-zA-Z0-9-]{8,64})/) || [])[1];
    const fresh = !sid;
    if (!sid) sid = crypto.randomUUID();
    const result = await chat({ contents: body.contents ?? [], message, asOf: body.asOf, provider: typeof body.provider === 'string' ? body.provider : undefined, sid, mockFail: Array.isArray(body.mockFail) ? body.mockFail.map(String) : undefined });
    const res = NextResponse.json(result);
    if (fresh) res.cookies.set('sgc_sid', sid, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 30 });
    return res;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
