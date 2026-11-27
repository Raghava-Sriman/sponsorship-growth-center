import { NextResponse } from 'next/server';
import { rpc, type RpcName } from '@/lib/server/db';

// Writes from the UI. Stage/qualification edits INSERT history rows (SQL functions); nothing is overwritten.
const STAGES = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed', 'lost', 'withdrawn'];
const QUAL = ['unreviewed', 'engaged', 'qualified', 'unqualified', 'dormant'];

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v.length < 2000 ? v : undefined);

const ACTIONS: Record<string, (a: Args) => { fn: RpcName; args: Args }> = {
  change_stage: (a) => {
    if (!STAGES.includes(String(a.stage))) throw new Error('Invalid stage');
    return {
      fn: 'change_opportunity_stage',
      args: {
        p_opportunity_id: str(a.opportunity_id), p_stage: a.stage, p_effective_at: str(a.effective_at) ?? null,
        p_confirmed_value_inr: a.confirmed_value_inr ?? null, p_proposed_value_inr: a.proposed_value_inr ?? null,
        p_owner_id: str(a.owner_id) ?? null,
      },
    };
  },
  change_qualification: (a) => {
    if (!QUAL.includes(String(a.status))) throw new Error('Invalid qualification status');
    return {
      fn: 'change_qualification',
      args: { p_brand_id: str(a.brand_id), p_status: a.status, p_reason: str(a.reason) ?? null, p_effective_at: str(a.effective_at) ?? null },
    };
  },
  create_tasks: (a) => {
    if (!Array.isArray(a.tasks) || a.tasks.length === 0 || a.tasks.length > 100) throw new Error('tasks must be a non-empty array');
    const createdBy = a.created_by === 'chatbot' ? 'chatbot' : 'user';
    return { fn: 'create_tasks', args: { p_tasks: a.tasks, p_created_by: createdBy } };
  },
  update_task: (a) => ({ fn: 'update_task', args: { p_id: Number(a.id), p_patch: a.patch ?? {} } }),
  update_payment: (a) => ({ fn: 'update_payment', args: { p_id: Number(a.id), p_patch: a.patch ?? {} } }),
  update_assumption: (a) => {
    const v = Number(a.value);
    if (!Number.isFinite(v)) throw new Error('value must be a number');
    return { fn: 'update_assumption', args: { p_key: str(a.key), p_value: v } };
  },
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const make = ACTIONS[body?.action];
    if (!make) return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
    const { fn, args } = make(body.args ?? {});
    const rows = await rpc(fn, args);
    return NextResponse.json({ ok: true, rows });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
