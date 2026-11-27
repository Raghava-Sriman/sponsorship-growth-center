import 'server-only';
import { rpc } from './db';
import { addDays } from '../dates';
import { DEFAULT_AS_OF } from '../format';

// Gemini (Google AI Studio) with function calling. The model never sees raw tables and never does arithmetic:
// every number comes from a tool that runs a SQL function.

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
// Used only when the primary model is overloaded (503) or rate-limited (429). One model per turn.
const FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS || 'gemini-flash-latest,gemini-3.7-flash,gemini-flash-lite-latest,gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.5-flash')
  .split(',').map((m) => m.trim()).filter((m) => m && m !== GEMINI_MODEL);
const API = 'https://generativelanguage.googleapis.com/v1beta/models';

type Part = { text?: string; functionCall?: { name: string; args?: Record<string, unknown> }; functionResponse?: unknown; thoughtSignature?: string; thought?: boolean };
export type Content = { role: 'user' | 'model'; parts: Part[] };
export type ToolCallLog = { name: string; args: Record<string, unknown>; rows: number; error?: string };
export type DraftTask = {
  title: string; description?: string | null; owner_id: string | null; owner_name: string | null;
  related_brand_id?: string | null; related_opportunity_id?: string | null; related_campaign_id?: string | null; due_date: string;
};
export type Draft = { draft_id: string; tasks: DraftTask[] };

const S = (type: string, description?: string, extra: Record<string, unknown> = {}) => ({ type, ...(description ? { description } : {}), ...extra });
const AS_OF = S('STRING', 'As-of date YYYY-MM-DD (end of day IST). Default: the date selected in the app.');

const DECLARATIONS = [
  { name: 'diagnose_partnership_gap', description: 'Call FIRST for "why are we behind", "what is going wrong" or "what should we do" questions. One call returns targets vs actuals and the gap, warm vs cold funnels (opportunities, confirmed, open opportunities, open pipeline), idle qualified brands counted by kind and by campaign + owner, the 7-day proposal rate, cold follow-up results, and owner workload. Every number is already computed.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'get_targets', description: 'Targets in force on the date (latest Targets version) vs actual qualified brands and confirmed partnerships, with gaps.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'get_funnel', description: 'Funnel counts and stage-to-stage rates: prospects, replied, positive-reply, meeting-held brands, qualified brands, opportunities, proposals (ever reached proposal_sent), confirmed, lost, confirmed value (cash/in-kind), open pipeline. Optional scope by campaign, channel or kind (warm/cold).',
    parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF, campaign_id: S('STRING', 'e.g. SC02'), channel: S('STRING', 'email | linkedin | introduction | web_inbound'), kind: S('STRING', 'warm | cold') } }) },
  { name: 'compare_campaigns', description: 'One row per sponsor campaign: every stage count, idle qualified brands, conversion rates, reply rate by touch, follow-up sends, confirmed value, and the scale/change/stop flag with its reason.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'get_reply_rates_by_touch', description: 'Reply and positive-reply rates by touch number (1st, 2nd, 3+ outreach to the same contact), plus the follow-up summary (2nd+ touches).', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF, campaign_id: S('STRING') } }) },
  { name: 'list_idle_qualified', description: 'Brands whose latest qualification is qualified but which have no opportunity. Returns summary_counts (already counted by kind warm/cold, and by kind + campaign + brand owner) plus the brand list with source campaign, kind, brand owner, days since qualified.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'list_stale_opportunities', description: 'Open opportunities with no stage change for at least `days` days, with owner and whether an open task exists.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF, days: S('INTEGER', 'default 14') } }) },
  { name: 'list_opportunities', description: 'Opportunities as of the date with latest stage, values, owner, source campaign, days since last change.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF, stage: S('STRING'), owner_id: S('STRING'), open_only: S('BOOLEAN') } }) },
  { name: 'get_deal_stats', description: 'Confirmed deals: count, total, cash/in-kind, average and median deal size, average/median days from opportunity creation to confirmation. group_by: industry | campaign | owner | support_type | kind (or omit for all).', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF, group_by: S('STRING') } }) },
  { name: 'get_cash_position', description: 'Signed cash, invoiced, received (before event and by date), unpaid, overdue, collection vs plan. Uses SIMULATED payments.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'get_owner_workload', description: 'Per owner: open opportunities, open pipeline value, stale opportunities, confirmed deals, idle qualified brands owned, open and overdue tasks.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'get_decision_flags', description: 'Slide-3 decision rules evaluated on the date (upfront terms, 7-day proposals, warm intros per week, cold follow-ups, stale deals, bundles, CSR) with flag and action.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'get_lost_deal_pricing', description: 'Lost opportunities with first vs peak proposed value and whether the ask was raised.', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'list_activations', description: 'Sponsor activations linked to attendee campaigns (association only, not causal uplift).', parameters: S('OBJECT', undefined, { properties: { as_of: AS_OF } }) },
  { name: 'list_tasks', description: 'Tasks in the app, filterable by owner, status (todo/doing/done), due date.', parameters: S('OBJECT', undefined, { properties: { owner_id: S('STRING'), status: S('STRING'), due_before: S('STRING'), open_only: S('BOOLEAN'), as_of: AS_OF } }) },
  { name: 'get_assumptions', description: 'Planning assumptions with value, how derived, and source (dataset / GHC experience / assumption).', parameters: S('OBJECT', undefined, { properties: {} }) },
  { name: 'get_plan_2026', description: '2026 model: cash collected before the fest for the 2025 estimate, base, intermediate bets and stretch, computed from the assumptions.', parameters: S('OBJECT', undefined, { properties: {} }) },
  { name: 'describe_schema', description: 'Every table and field that exists, with meaning. Use it to decide whether the data can answer a question at all.', parameters: S('OBJECT', undefined, { properties: {} }) },
  { name: 'propose_tasks', description: 'Draft tasks for the user to review. Does NOT save anything: the user must click Confirm in the UI. Use owner IDs from tool results.',
    parameters: S('OBJECT', undefined, {
      properties: {
        tasks: S('ARRAY', undefined, {
          items: S('OBJECT', undefined, {
            properties: {
              title: S('STRING'), description: S('STRING'), owner_id: S('STRING', 'e.g. T01'),
              related_brand_id: S('STRING'), related_opportunity_id: S('STRING'), related_campaign_id: S('STRING'),
              due_date: S('STRING', 'YYYY-MM-DD; default as-of + 7 days'),
            },
            required: ['title'],
          }),
        }),
      },
      required: ['tasks'],
    }) },
];

function systemPrompt(asOf: string) {
  return `You are the analyst inside the Sponsorship Growth Center, a command center for the CampusFest sponsorship team.
The data is CampusFest 2025 (history): synthetic records 15 Jan - 20 Apr 2025; the event ran 12-13 Apr 2025 (start 10:00 IST). All times IST.
The user has selected as-of date ${asOf}. Use it for every tool call unless the user asks about another date.

RULES
1. Answer only from tool results. Call tools first; never guess or use outside knowledge about brands. If you need a number, call a tool.
2. Do not do arithmetic yourself. Quote numbers exactly as tools return them (gaps, rates, averages and totals are already computed). Format money in Indian style (Rs 91,667; Rs 22.4 lakh). Rates come as fractions: 0.4111 = 41%.
3. Always state the as-of date and quote the numbers you used.
4. Separate "What the data shows" from "Assumptions". When you use an assumption, name it and its source (dataset / GHC experience / assumption) from get_assumptions.
5. If no field supports the question (for example sponsor marketing budgets, audience demographics, why a brand said no, bank receipts), call describe_schema, then say plainly that the data cannot answer it, why, and what data would answer it. Do not estimate.
6. Activations and campaign links are associations, never causes. Never say a campaign or activation caused an outcome.
7. Payments are SIMULATED. Whenever you use cash collected, invoiced or received figures, say they come from simulated payments, not source data. confirmed_value_inr is a reported value, not cash received; in-kind never counts as cash.
8. Populations differ: outreach attempts, contacts, brands, qualified brands, opportunities and confirmed partnerships are not interchangeable.
9. Tasks: you can only DRAFT tasks with propose_tasks. When asked to create tasks for a set of brands or opportunities, draft ONE task per item (every one, using IDs from tool results), not a sample. Never say tasks were created or saved; say they are drafted and the user must click Confirm. Assign each task to an owner_id that appears in the data (brand owner for idle brands, opportunity owner for open deals), considering get_owner_workload when the user asks who should take work.
10. Warm = campaigns sourced by introduction or web inbound (SC02, SC04, SC05). Cold = email and LinkedIn outreach (SC01, SC03, SC06).
11. For "why are we behind", "what is wrong" or "what should we do" questions, call diagnose_partnership_gap first and build the answer from it: the gap, warm vs cold confirmed, and the idle qualified brands by kind (quote the warm idle count). Quote every count exactly as returned; never add, subtract or count list rows yourself.
Keep answers short: a one-line answer, then 3-6 bullets with the numbers, then a recommendation if asked.`;
}

const compact = (rows: Record<string, unknown>[], max = 80) => {
  const out = rows.slice(0, max).map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== '')));
  return rows.length > max ? { rows: out, truncated: true, total_rows: rows.length } : { rows: out };
};

async function runTool(name: string, args: Record<string, unknown>, ctx: { asOf: string; drafts: Draft[] }) {
  const asOf = typeof args.as_of === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.as_of) ? args.as_of : ctx.asOf;
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  switch (name) {
    case 'diagnose_partnership_gap': {
      const [targets, warm, cold, idle, sla, followUps, workload] = await Promise.all([
        rpc('get_targets', { as_of: asOf }),
        rpc('get_funnel', { as_of: asOf, p_kind: 'warm' }),
        rpc('get_funnel', { as_of: asOf, p_kind: 'cold' }),
        rpc('get_idle_qualified_summary', { as_of: asOf }),
        rpc('get_proposal_sla', { as_of: asOf }),
        rpc('get_follow_up_summary', { as_of: asOf }),
        rpc('get_owner_workload', { as_of: asOf }),
      ]);
      const pickFunnel = (f: Record<string, unknown> | undefined) => f && {
        prospects: f.prospects, qualified_brands: f.qualified_brands, opportunities: f.opportunities, confirmed: f.confirmed,
        lost: f.lost, open_opportunities: f.open_opportunities, confirmed_value_inr: f.confirmed_value_inr, open_pipeline_inr: f.open_pipeline_inr,
      };
      return {
        as_of: asOf, targets: targets[0],
        warm_campaigns_SC02_SC04_SC05: pickFunnel(warm[0] as Record<string, unknown>),
        cold_campaigns_SC01_SC03_SC06: pickFunnel(cold[0] as Record<string, unknown>),
        idle_qualified_brands_counts: idle,
        proposal_within_7_days: sla[0],
        cold_follow_ups_touch2_plus: followUps[0],
        owner_workload: workload,
      };
    }
    case 'get_targets': return compact(await rpc('get_targets', { as_of: asOf }));
    case 'get_funnel': return compact(await rpc('get_funnel', { as_of: asOf, campaign_id: s(args.campaign_id), p_channel: s(args.channel), p_kind: s(args.kind) }));
    case 'compare_campaigns': return compact(await rpc('compare_campaigns', { as_of: asOf }));
    case 'get_reply_rates_by_touch': {
      const [touch, follow] = await Promise.all([
        rpc('get_reply_rates_by_touch', { as_of: asOf, campaign_id: s(args.campaign_id) }),
        rpc('get_follow_up_summary', { as_of: asOf, campaign_id: s(args.campaign_id) }),
      ]);
      return { by_touch: compact(touch).rows, follow_up_summary: follow[0] };
    }
    case 'list_idle_qualified': {
      const [summary, brands] = await Promise.all([
        rpc('get_idle_qualified_summary', { as_of: asOf }),
        rpc('list_idle_qualified', { as_of: asOf }),
      ]);
      return { summary_counts: summary, brands: compact(brands).rows };
    }
    case 'list_stale_opportunities': return compact(await rpc('list_stale_opportunities', { as_of: asOf, days: Number(args.days) || 14 }));
    case 'list_opportunities': {
      const rows = await rpc<Record<string, unknown>>('opportunities_asof', { as_of: asOf });
      return compact(rows.filter((r) => (!args.stage || r.stage === args.stage) && (!args.owner_id || r.owner_id === args.owner_id) && (!args.open_only || r.is_open)));
    }
    case 'get_deal_stats': return compact(await rpc('get_deal_stats', { as_of: asOf, group_by: s(args.group_by) }));
    case 'get_cash_position': return { ...compact(await rpc('get_cash_position', { as_of: asOf })), simulated: true };
    case 'get_owner_workload': return compact(await rpc('get_owner_workload', { as_of: asOf }));
    case 'get_decision_flags': return compact(await rpc('get_decision_flags', { as_of: asOf }));
    case 'get_lost_deal_pricing': return compact(await rpc('get_lost_deal_pricing', { as_of: asOf }));
    case 'list_activations': return { ...compact(await rpc('list_activations', { as_of: asOf })), note: 'Association only, not causal uplift.' };
    case 'list_tasks': return compact(await rpc('list_tasks', { p_owner_id: s(args.owner_id), p_status: s(args.status), p_due_before: s(args.due_before), p_open_only: !!args.open_only, as_of: asOf }));
    case 'get_assumptions': return compact(await rpc('get_assumptions'));
    case 'get_plan_2026': return compact(await rpc('plan_2026'));
    case 'describe_schema': {
      const rows = await rpc<{ table_name: string; column_name: string; data_type: string; meaning: string; origin: string }>('describe_schema');
      const tables: Record<string, string[]> = {};
      for (const r of rows) (tables[`${r.table_name} (${r.origin})`] ??= []).push(`${r.column_name}: ${r.meaning}`);
      return { tables };
    }
    case 'propose_tasks': {
      const owners = await rpc<{ owner_id: string; owner_name: string }>('list_owners');
      const byId = new Map(owners.map((o) => [o.owner_id, o.owner_name]));
      const raw = Array.isArray(args.tasks) ? (args.tasks as Record<string, unknown>[]) : [];
      const tasks: DraftTask[] = raw.slice(0, 50).map((t) => {
        const oid = s(t.owner_id);
        return {
          title: String(t.title ?? 'Untitled task').slice(0, 200), description: s(t.description),
          owner_id: oid && byId.has(oid) ? oid : null, owner_name: oid ? byId.get(oid) ?? null : null,
          related_brand_id: s(t.related_brand_id), related_opportunity_id: s(t.related_opportunity_id), related_campaign_id: s(t.related_campaign_id),
          due_date: s(t.due_date) && /^\d{4}-\d{2}-\d{2}$/.test(String(t.due_date)) ? String(t.due_date) : addDays(asOf, 7),
        };
      });
      const unknownOwners = raw.map((t) => s(t.owner_id)).filter((o) => o && !byId.has(o));
      const draft: Draft = { draft_id: `draft-${Date.now().toString(36)}`, tasks };
      ctx.drafts.push(draft);
      return {
        status: 'DRAFT_NOT_SAVED', draft_id: draft.draft_id, task_count: tasks.length, tasks,
        unknown_owner_ids: unknownOwners,
        instruction: 'Nothing has been written. Tell the user to review the draft and click Confirm in the chat panel to create these tasks.',
      };
    }
    default: throw new Error(`Unknown tool ${name}`);
  }
}

class RetryableError extends Error {}
// Models whose free-tier DAILY quota is used up are skipped for an hour (per server instance).
const exhaustedUntil = new Map<string, number>();
const isExhausted = (m: string) => (exhaustedUntil.get(m) ?? 0) > Date.now();

async function callGemini(model: string, body: unknown) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    let res: Response;
    try {
      res = await fetch(`${API}/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(Number(process.env.GEMINI_TIMEOUT_MS) || 45000),
      });
    } catch (e) {
      console.log(`[chat] ${model} timeout/network after ${Date.now() - t0}ms`);
      throw new RetryableError(`Gemini ${model}: ${e instanceof Error ? e.name : 'network error'}`);
    }
    console.log(`[chat] ${model} ${res.status} ${Date.now() - t0}ms`);
    if (res.ok) return res.json();
    const text = await res.text();
    last = `Gemini ${model} ${res.status}: ${text.slice(0, 300)}`;
    // Some fallback models do not accept thinkingLevel: retry once without it.
    const b = body as { generationConfig?: { thinkingConfig?: unknown } };
    if (res.status === 400 && /thinking/i.test(text) && b.generationConfig?.thinkingConfig) {
      body = { ...b, generationConfig: { ...b.generationConfig, thinkingConfig: undefined } };
      attempt--;
      continue;
    }
    if (res.status === 429 && /PerDay/i.test(text)) {
      exhaustedUntil.set(model, Date.now() + 3600_000);
      throw new RetryableError(last);
    }
    if (res.status === 429 || res.status >= 500) {
      if (attempt === 0) { await new Promise((r) => setTimeout(r, 1200)); continue; }
      throw new RetryableError(last);
    }
    throw new Error(last);
  }
  throw new RetryableError(last);
}

export async function chat({ contents, message, asOf }: { contents: Content[]; message: string; asOf?: string }) {
  const day = asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : DEFAULT_AS_OF;
  const history: Content[] = Array.isArray(contents) ? contents.slice(-80) : [];
  // keep history starting at a user text turn so call/response pairs stay intact
  while (history.length && !(history[0].role === 'user' && history[0].parts?.some((p) => typeof p.text === 'string'))) history.shift();
  history.push({ role: 'user', parts: [{ text: message }] });

  const ctx = { asOf: day, drafts: [] as Draft[] };
  const toolCalls: ToolCallLog[] = [];
  const candidates = [GEMINI_MODEL, ...FALLBACK_MODELS];
  let modelIdx = 0;
  while (modelIdx < candidates.length - 1 && isExhausted(candidates[modelIdx])) modelIdx++;
  const turnStart = history.length - 1; // index of this turn's user message
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  // Overload handling: before any tool call, move straight to the next model. Mid-turn, first retry the same model
  // (503 spikes are short), then switch and replace this turn's thought signatures with Google's documented
  // placeholder, because signatures are only valid for the model that produced them.
  const callAny = async (makeBody: () => unknown) => {
    let midTurnRetries = 0;
    for (;;) {
      try { return await callGemini(candidates[modelIdx], makeBody()); }
      catch (e) {
        if (!(e instanceof RetryableError)) throw e;
        if (toolCalls.length > 0 && midTurnRetries < 3) { midTurnRetries++; await sleep(2000 * midTurnRetries); continue; }
        if (modelIdx >= candidates.length - 1) throw e;
        modelIdx++;
        while (modelIdx < candidates.length - 1 && isExhausted(candidates[modelIdx])) modelIdx++;
        midTurnRetries = 0;
        if (toolCalls.length > 0) {
          for (const c of history.slice(turnStart)) for (const p of c.parts) if (p.thoughtSignature) p.thoughtSignature = 'skip_thought_signature_validator';
        }
      }
    }
  };
  for (let round = 0; round < 8; round++) {
    const out = await callAny(() => ({
      systemInstruction: { parts: [{ text: systemPrompt(day) }] },
      contents: history,
      tools: [{ functionDeclarations: DECLARATIONS }],
      toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
      generationConfig: { temperature: 0.2, thinkingConfig: { thinkingLevel: 'low' } },
    }));
    const cand = out.candidates?.[0];
    const parts: Part[] = cand?.content?.parts ?? [];
    if (!parts.length) {
      const reason = cand?.finishReason || out.promptFeedback?.blockReason || 'empty response';
      history.push({ role: 'model', parts: [{ text: `(No answer: ${reason})` }] });
      break;
    }
    history.push({ role: 'model', parts });
    const calls = parts.filter((p) => p.functionCall);
    if (!calls.length) break;
    const responses: Part[] = [];
    for (const p of calls) {
      const { name, args = {} } = p.functionCall!;
      try {
        const result = await runTool(name, args, ctx);
        const rows = Array.isArray((result as { rows?: unknown[] }).rows) ? (result as { rows: unknown[] }).rows.length : 1;
        toolCalls.push({ name, args, rows });
        responses.push({ functionResponse: { name, response: { result } } });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        toolCalls.push({ name, args, rows: 0, error: msg });
        responses.push({ functionResponse: { name, response: { error: msg } } });
      }
    }
    history.push({ role: 'user', parts: responses });
  }
  const last = [...history].reverse().find((c) => c.role === 'model');
  const reply = (last?.parts ?? []).filter((p) => p.text && !p.thought).map((p) => p.text).join('\n').trim()
    || 'I could not produce an answer. Please try rephrasing.';
  return { reply, contents: history, toolCalls, drafts: ctx.drafts, model: candidates[modelIdx], asOf: day };
}
