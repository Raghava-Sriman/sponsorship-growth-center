import { NextResponse, after } from 'next/server';
import { prewarm } from '@/lib/server/prewarm';
import { dropSession, rpc, visitorScope, type RpcName } from '@/lib/server/db';
import { COPY_COOKIE, SESSION_COOKIE, SESSION_HOURS } from '@/lib/server/scope';
import { DEFAULT_AS_OF } from '@/lib/format';
import { MAX_BODY_CHARS, WRITE_HOURLY_LIMIT, clientIp, oversized, writeBlock } from '@/lib/server/guard';
import { ipKey } from '@/lib/server/integrity';
import { take } from '@/lib/server/limit';

// Writes from the UI. Stage/qualification edits INSERT history rows (SQL functions); nothing in the source history is overwritten.
// Every write is recorded in edit_log by database triggers, with the actor and the as-of date sent here.
const STAGES = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed', 'lost', 'withdrawn'];
const QUAL = ['unreviewed', 'engaged', 'qualified', 'unqualified', 'dormant'];
const COST_CATEGORIES = ['collateral', 'activation delivery', 'stall', 'travel'];

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v.length < 2000 ? v : undefined);
const num = (v: unknown) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error('value must be a number'); return n; };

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
    return { fn: 'create_tasks', args: { p_tasks: a.tasks, p_created_by: createdBy, p_draft_key: str(a.draft_key) ?? null } };
  },
  update_task: (a) => ({ fn: 'update_task', args: { p_id: num(a.id), p_patch: a.patch ?? {} } }),
  update_payment: (a) => ({ fn: 'update_payment', args: { p_id: num(a.id), p_patch: a.patch ?? {} } }),
  record_payment: (a) => ({ fn: 'record_payment', args: { p_payment_id: num(a.payment_id), p_amount: num(a.amount), p_received_at: str(a.received_at), p_reference: str(a.reference), p_tds: a.tds === undefined || a.tds === '' ? 0 : num(a.tds), p_verification: a.verification === 'pending' ? 'pending' : 'verified', p_provenance: 'user' } }),
  record_refund: (a) => ({ fn: 'record_refund', args: { p_payment_id: num(a.payment_id), p_amount: num(a.amount), p_received_at: str(a.received_at), p_reference: str(a.reference) } }),
  verify_payment: (a) => ({ fn: 'verify_payment', args: { p_receipt_id: num(a.receipt_id) } }),
  update_assumption: (a) => ({ fn: 'update_assumption', args: { p_key: str(a.key), p_value: num(a.value) } }),
  update_setting: (a) => ({ fn: 'update_setting', args: { p_key: str(a.key), p_value: a.value === undefined ? null : num(a.value), p_value_text: str(a.value_text) ?? null } }),
  update_threshold: (a) => ({ fn: 'update_flag_threshold', args: { p_key: str(a.key), p_value: num(a.value) } }),
  update_initiative: (a) => ({ fn: 'update_initiative', args: { p_id: str(a.id), p_patch: a.patch ?? {} } }),
  upsert_budget: (a) => {
    if (!['campaign', 'initiative'].includes(String(a.scope))) throw new Error('scope must be campaign or initiative');
    return { fn: 'upsert_budget', args: { p_scope: a.scope, p_scope_id: str(a.scope_id), p_budget_inr: num(a.budget_inr) } };
  },
  upsert_cost: (a) => {
    const c = (a.cost ?? {}) as Args;
    if (c.category !== undefined && !COST_CATEGORIES.includes(String(c.category))) throw new Error('Invalid cost category');
    if (!c.id && !['campaign', 'initiative'].includes(String(c.scope))) throw new Error('scope must be campaign or initiative');
    return { fn: 'upsert_cost', args: { p_cost: c } };
  },
  delete_cost: (a) => ({ fn: 'delete_cost', args: { p_id: num(a.id) } }),
  upsert_campaign: (a) => ({ fn: 'upsert_campaign', args: { p: a.campaign ?? {} } }),
  update_renewal: (a) => {
    const patch = (a.patch ?? {}) as Args;
    if (patch.status !== undefined && !['not contacted', 'contacted', 'in talks', 'renewed', 'declined'].includes(String(patch.status))) throw new Error('Invalid renewal status');
    return { fn: 'update_renewal', args: { p_brand_id: str(a.brand_id), p_patch: patch } };
  },
  update_deliverable: (a) => {
    const patch = (a.patch ?? {}) as Args;
    if (patch.status !== undefined && !['pending', 'delivered', 'proof logged'].includes(String(patch.status))) throw new Error('Invalid deliverable status');
    return { fn: 'update_deliverable', args: { p_id: num(a.id), p_patch: patch } };
  },
  assign_tier: (a) => {
    if (a.tier && !['Associate', 'Partner', 'Gold', 'Title'].includes(String(a.tier))) throw new Error('Invalid tier');
    return { fn: 'assign_tier', args: { p_opportunity_id: str(a.opportunity_id), p_tier: str(a.tier) ?? null, p_addon: a.addon === true, p_as_of: str(a.as_of) ?? null } };
  },
  open_opportunity: (a) => {
    if (a.stage !== undefined && !['prospecting', 'contacted', 'proposal_sent', 'negotiating'].includes(String(a.stage))) throw new Error('Invalid stage');
    if (a.support_type !== undefined && !['cash', 'in_kind'].includes(String(a.support_type))) throw new Error('Invalid support type');
    return {
      fn: 'open_opportunity',
      args: { p_brand_id: str(a.brand_id), p_owner_id: str(a.owner_id) ?? null, p_stage: str(a.stage) ?? 'proposal_sent',
        p_value_inr: a.value_inr === undefined || a.value_inr === null || a.value_inr === '' ? null : num(a.value_inr),
        p_support_type: str(a.support_type) ?? 'cash', p_effective_at: str(a.effective_at) ?? null },
    };
  },
  new_deal: (a) => {
    if (a.stage !== undefined && !['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed'].includes(String(a.stage))) throw new Error('Invalid stage');
    if (a.support_type !== undefined && !['cash', 'in_kind'].includes(String(a.support_type))) throw new Error('Invalid support type');
    if (a.tier && !['Associate', 'Partner', 'Gold', 'Title'].includes(String(a.tier))) throw new Error('Invalid tier');
    const opt = (v: unknown) => (v === undefined || v === null || v === '' ? null : v);
    return {
      fn: 'new_deal',
      args: { p_brand_id: str(a.brand_id) ?? null, p_brand_name: str(a.brand_name) ?? null, p_industry: str(a.industry) ?? null,
        p_brand_owner_id: str(a.brand_owner_id) ?? null, p_campaign_id: str(a.campaign_id) ?? null, p_tier: str(a.tier) ?? null,
        p_value_inr: opt(a.value_inr) === null ? null : num(a.value_inr), p_support_type: str(a.support_type) ?? 'cash',
        p_owner_id: str(a.owner_id) ?? null, p_stage: str(a.stage) ?? 'proposal_sent', p_expected_sign_date: str(a.expected_sign_date) ?? null,
        p_effective_at: str(a.effective_at) ?? null },
    };
  },
  close_deal: (a) => {
    if (!['lost', 'withdrawn'].includes(String(a.outcome))) throw new Error('Outcome must be lost or withdrawn');
    if (!str(a.reason)?.trim()) throw new Error('A reason is required');
    return { fn: 'close_deal', args: { p_opportunity_id: str(a.opportunity_id), p_outcome: a.outcome, p_reason: str(a.reason), p_effective_at: str(a.effective_at) ?? null } };
  },
  todo_accept: (a) => ({ fn: 'todo_accept', args: { p_rule_key: str(a.rule_key), p_ref_id: str(a.ref_id), p_as_of: str(a.as_of) ?? null, p_owner_id: str(a.owner_id) ?? null } }),
  todo_dismiss: (a) => ({ fn: 'todo_dismiss', args: { p_rule_key: str(a.rule_key), p_ref_id: str(a.ref_id) } }),
  create_renewal_task: (a) => ({ fn: 'create_renewal_task', args: { p_opportunity_id: str(a.opportunity_id), p_as_of: str(a.as_of) ?? null } }),
};
const NEW_COPIES_PER_HOUR = 20;
const MAX_BATCH = 30;
// One database write per visitor request is slow when repeated, because each one is followed by a cache re-warm; a batch re-warms once.
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_CHARS) return NextResponse.json({ error: 'Request too large' }, { status: 413 });
    const body = JSON.parse(text);
    const reset = body?.action === 'reset_demo';
    // "open_opportunities" is the same write as "open_opportunity", for several brands in one request (the guided tour).
    const batch = body?.action === 'open_opportunities';
    const action = batch ? 'open_opportunity' : String(body?.action);
    const make = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
    const items = batch && Array.isArray(body.args?.items) ? (body.args.items as Args[]) : [];
    if (batch && (items.length === 0 || items.length > MAX_BATCH)) return NextResponse.json({ error: `A batch needs 1 to ${MAX_BATCH} items` }, { status: 400 });
    if (!make && !reset) return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
    const blocked = writeBlock();
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
    if (oversized(body.args)) return NextResponse.json({ error: 'Text is too long' }, { status: 413 });
    let used = 0;
    for (let i = 0; i < (batch ? items.length : 1); i++) used = await take(ipKey(clientIp(req.headers)) + '-w'); // every item counts as an edit
    if (used > WRITE_HOURLY_LIMIT) return NextResponse.json({ error: 'Too many edits this hour. Try again later.' }, { status: 429 });
    const visitor = await visitorScope();
    const sid = visitor.sid ?? crypto.randomUUID();
    const secure = new URL(req.url).protocol === 'https:';
    const cookie = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure };
    if (reset) {
      if (body.args?.confirm !== 'RESET') return NextResponse.json({ error: 'Reset needs confirmation' }, { status: 400 });
      await dropSession(sid);   // only this visitor's copy
      const done = NextResponse.json({ ok: true, rows: [] });
      done.cookies.delete(COPY_COOKIE);
      return done;
    }
    if (!visitor.copy && await take(ipKey(clientIp(req.headers)) + '-s') > NEW_COPIES_PER_HOUR) return NextResponse.json({ error: 'Too many new demo sessions from this network this hour. Try again later.' }, { status: 429 });
    const calls = (batch ? items : [body.args ?? {}]).map((a) => make!(a)); // all validated before any is written
    const { fn, args } = calls[0];
    const actor = body?.args?.created_by === 'chatbot' ? 'chatbot draft, confirmed by web user' : 'web user';
    const asOf = typeof body?.asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.asOf) ? body.asOf : DEFAULT_AS_OF;
    // Headline numbers before the edit: the last snapshot's "after" when it is for the same date (no extra query), else computed once.
    const was = { sid, copy: visitor.copy };
    let before: unknown = null;
    try {
      const last = (await rpc<{ as_of: string; after: unknown }>('get_edit_snapshots', { p_limit: 1 }, was))[0];
      before = last && String(last.as_of).slice(0, 10) === asOf && last.after ? last.after : (await rpc('get_headline', { as_of: asOf }, was))[0] ?? null;
    } catch { before = null; }
    const rows: unknown[] = [];
    for (const c of calls) rows.push(...await rpc(c.fn, c.args, { actor, asOf, sid }));
    const now = { sid, copy: Date.now().toString(36) };
    // The write has answered. In the background: refill the cache entries the next page needs, then record what the edit changed
    // (headline numbers before and after) so the Copilot can explain it. Nothing here is on the request path.
    const summary = batch ? `open_opportunity: ${calls.length} brands` : `${String(body.action)}: ${Object.entries(args).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object').map(([k, v]) => `${k.replace(/^p_/, '')}=${String(v).slice(0, 40)}`).join(', ')}`.slice(0, 300);
    after(async () => {
      await prewarm(asOf, now);
      try {
        const aft = (await rpc('get_headline', { as_of: asOf }, now))[0] ?? null;
        await rpc('record_edit_snapshot', { p_as_of: asOf, p_action: action, p_summary: summary, p_before: before, p_after: aft }, now);
      } catch { /* a missing snapshot only means the Copilot has no before/after for this edit */ }
    });
    const res = NextResponse.json({ ok: true, rows });
    res.cookies.set(SESSION_COOKIE, sid, { ...cookie, maxAge: 60 * 60 * 24 * 30 });
    res.cookies.set(COPY_COOKIE, now.copy, { ...cookie, maxAge: 60 * 60 * SESSION_HOURS });
    return res;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
