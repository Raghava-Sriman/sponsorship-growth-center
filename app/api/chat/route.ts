import { NextResponse } from 'next/server';
import { chat } from '@/lib/server/chat';

export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const message = typeof body?.message === 'string' ? body.message.slice(0, 4000) : '';
    if (!message.trim()) return NextResponse.json({ error: 'message is required' }, { status: 400 });
    const result = await chat({ contents: body.contents ?? [], message, asOf: body.asOf, provider: typeof body.provider === 'string' ? body.provider : undefined });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
