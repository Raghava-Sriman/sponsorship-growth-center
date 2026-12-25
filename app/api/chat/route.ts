import { NextResponse } from 'next/server';
import { chat } from '@/lib/server/chat';
import { MAX_BODY_CHARS, clientIp, isDeployed, trimHistory } from '@/lib/server/guard';
import { ipKey, signContents, verifyContents } from '@/lib/server/integrity';

export const maxDuration = 300;

export async function POST(req: Request) {
  const startedAt = Date.now(); // the answer's time limit counts from here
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
    const ask = (live: { onStep?: (name: string) => void; onDelta?: (text: string) => void; onReset?: () => void } = {}) => chat({
      contents: verifyContents(body.contents, body.sig), message, asOf: body.asOf, sid: sid!, ip: ipKey(clientIp(req.headers)), ...live, startedAt,
      provider: tests && typeof body.provider === 'string' ? body.provider : undefined,
      mockFail: tests && Array.isArray(body.mockFail) ? body.mockFail.map(String) : undefined,
    });
    const reply = (result: Awaited<ReturnType<typeof chat>>) => {
      const contents = trimHistory(result.contents);
      return { ...result, contents, sig: signContents(contents) };
    };
    const setSession = fresh ? `sgc_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}` : null;
    if (req.headers.get('accept')?.includes('application/x-ndjson')) {
      // One line per figure read ({step}), the answer text as it is written ({delta}; {reset} clears it), then the whole result,
      // so the visitor can watch what it is doing.
      const encoder = new TextEncoder();
      let closed = false; // nothing may be written after the result, or after the visitor has gone
      const stream = new ReadableStream({
        async start(controller) {
          const send = (item: unknown) => { if (!closed) controller.enqueue(encoder.encode(`${JSON.stringify(item)}\n`)); };
          try { send(reply(await ask({ onStep: (step) => send({ step }), onDelta: (delta) => send({ delta }), onReset: () => send({ reset: true }) }))); }
          catch (e) { send({ error: e instanceof Error ? e.message : String(e) }); }
          if (!closed) { closed = true; controller.close(); }
        },
        cancel() { closed = true; },
      });
      return new Response(stream, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', ...(setSession ? { 'set-cookie': setSession } : {}) } });
    }
    const res = NextResponse.json(reply(await ask()));
    if (setSession) res.headers.append('set-cookie', setSession);
    return res;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
