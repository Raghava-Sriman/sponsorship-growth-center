import { NextResponse } from 'next/server';
import { chat } from '@/lib/server/chat';
import { MAX_BODY_CHARS, clientIp, isDeployed, trimHistory } from '@/lib/server/guard';
import { ipKey, signContents, verifyContents } from '@/lib/server/integrity';

export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const text = await req.text();
    if (text.length > 4 * MAX_BODY_CHARS) return NextResponse.json({ error: 'Conversation too long. Start a new chat.' }, { status: 413 });
    const body = JSON.parse(text);
    const message = typeof body?.message === 'string' ? body.message.slice(0, 4000) : '';
    if (!message.trim()) return NextResponse.json({ error: 'message is required' }, { status: 400 });
    // A random per-browser session id (no personal data) for the per-visitor AI limit.
    const cookie = req.headers.get('cookie') ?? '';
    let sid = (cookie.match(/(?:^|; )sgc_sid=([a-zA-Z0-9-]{8,64})/) || [])[1];
    const fresh = !sid;
    if (!sid) sid = crypto.randomUUID();
    // Forcing a provider or a failure is for local tests only: on a deployment it would skip the visitor limit.
    const tests = !isDeployed();
    const result = await chat({
      contents: verifyContents(body.contents, body.sig), message, asOf: body.asOf, sid, ip: ipKey(clientIp(req.headers)),
      provider: tests && typeof body.provider === 'string' ? body.provider : undefined,
      mockFail: tests && Array.isArray(body.mockFail) ? body.mockFail.map(String) : undefined,
    });
    const contents = trimHistory(result.contents);
    const res = NextResponse.json({ ...result, contents, sig: signContents(contents) });
    if (fresh) res.cookies.set('sgc_sid', sid, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 30 });
    return res;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
