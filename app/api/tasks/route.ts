import { NextResponse } from 'next/server';
import { rpc } from '@/lib/server/db';

// Read-only task list (used by the chatbot test to prove drafts write nothing).
export async function GET() {
  try {
    const rows = await rpc('list_tasks', {});
    return NextResponse.json({ count: rows.length, rows });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
