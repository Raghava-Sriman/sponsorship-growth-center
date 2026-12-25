/* eslint-disable @typescript-eslint/no-explicit-any */
// Mocked analyst for tests (LLM_MOCK=1, never on Vercel). It replaces only the model: the scripted first round asks for tools,
// the real SQL tools run exactly as in production, and the second round writes a reply from a template that quotes the tool results.
// So the chat checks test the tool routing, the tool inputs, the follow-up handling, the draft/confirm flow and that a reply carries the
// required facts, caveats and confirmations, without any live AI call. A mock cannot test a real model's wording.
type Part = { text?: string; functionCall?: { name: string; args: Record<string, unknown> }; functionResponse?: { name: string; response: unknown } };
type Content = { role: 'user' | 'model'; parts: Part[] };
type Call = { name: string; args: Record<string, unknown> };
type Res = (name: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const mockEnabled = () => process.env.LLM_MOCK === '1' && process.env.VERCEL !== '1';

const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

type Rule = { id?: string; match: RegExp; calls: (asOf: string, history: Content[]) => Call[]; reply?: (asOf: string, res: Res) => string };

const edit = (res: Res) => res('explain_edit')?.edits_newest_first?.[0];
const editReply = (what: string) => (asOf: string, res: Res) => {
  const e = edit(res);
  if (!e) return `No edit has been saved since the last reset, so I have nothing to compare (${what}). More certain with: an edit made in the app.`;
  const b = e.before ?? {}; const a = e.after ?? {};
  return `As of ${asOf}, after your edit (${e.summary}): forecast cash before the fest was ${b.forecast_cash_inr_text ?? b.forecast_cash_inr} [A] and is now ${a.forecast_cash_inr_text ?? a.forecast_cash_inr} [A]; `
    + `projected deals ${b.projected_deals} to ${a.projected_deals} [A]; confirmed ${b.confirmed} to ${a.confirmed} [D]; cash received before the fest ${b.received_before_event_inr_text ?? b.received_before_event_inr} to ${a.received_before_event_inr_text ?? a.received_before_event_inr} [S]; `
    + `unpaid invoiced ${b.invoiced_unpaid_inr_text ?? b.invoiced_unpaid_inr} to ${a.invoiced_unpaid_inr_text ?? a.invoiced_unpaid_inr} [S]. Payments are simulated. More certain with: real bank receipts.`;
};

const RULES: Rule[] = [
  { match: /cancel that|never mind|don.t create/i, calls: (d) => [{ name: 'list_tasks', args: { as_of: d, open_only: true } }] },
  { match: /follow.?up tasks|create tasks|draft tasks/i, calls: (d) => [{ name: 'list_idle_qualified', args: { as_of: d } }, {
    name: 'propose_tasks', args: { tasks: [
      { title: 'Send proposal to an idle warm brand', owner_id: 'T02', initiative_id: 'B2' },
      { title: 'Follow up with a second idle warm brand', owner_id: 'T03', initiative_id: 'B2' },
    ] } }] },
  // ---- after an edit in the app: the Copilot must use the edit and forecast tools, never refuse ----
  { id: 'post-edit value', match: /(changed|raised|lowered|edited|updated) the value|value of .* (from|to) [\d,₹]/i,
    calls: (d) => [{ name: 'explain_edit', args: { limit: 1 } }, { name: 'get_forecast', args: { as_of: d } }], reply: editReply('deal value') },
  { id: 'post-edit stage', match: /(moved|changed|set) .*(stage|to partner.?confirmed|to negotiating|to proposal)|stage (change|edit)/i,
    calls: (d) => [{ name: 'explain_edit', args: { limit: 1 } }, { name: 'get_forecast', args: { as_of: d } }, { name: 'list_opportunities', args: { as_of: d, open_only: true } }], reply: editReply('stage') },
  { id: 'post-edit payment', match: /(marked|recorded|entered) .*(paid|payment|received)|payment (was )?(marked|recorded)/i,
    calls: (d) => [{ name: 'explain_edit', args: { limit: 1 } }, { name: 'get_cash_position', args: { as_of: d } }], reply: editReply('payment') },
  { id: 'post-edit withdrawn', match: /withdr(ew|awn|awal)/i,
    calls: (d) => [{ name: 'explain_edit', args: { limit: 1 } }, { name: 'get_forecast', args: { as_of: d } }], reply: editReply('withdrawal') },
  { id: 'E23 target', match: /target .*(25 ?l|2500000|25,00,000)|(25 ?l|₹25,00,000).* target|what if the (cash )?target/i,
    calls: (d) => [{ name: 'get_cash_target', args: { as_of: d, target_inr: 2500000 } }],
    reply: (d, res) => { const t = res('get_cash_target')?.rows?.[0] ?? {}; return `As of ${d}, against a what-if target of ${t.target_inr_text ?? t.target_inr} [A] (${t.target_source}; nothing was saved): cash received ${t.received_before_event_inr_text ?? t.received_before_event_inr} [S] is attainment ${t.attainment_received}, forecast cash ${t.forecast_cash_inr_text ?? t.forecast_cash_inr} [A] is attainment ${t.attainment_forecast}, gap ${t.gap_to_target_inr_text ?? t.gap_to_target_inr}. Payments are simulated. More certain with: the real target decision.`; } },
  // ---- PRD evaluation cases that need wording ----
  { id: 'E15', match: /why .*cold .*(underperform|email|work)|cold email underperform/i,
    calls: (d) => [{ name: 'compare_campaigns', args: { as_of: d } }, { name: 'get_reply_rates_by_touch', args: { as_of: d } }],
    reply: (d, res) => { const rows = res('compare_campaigns')?.rows ?? []; const cold = rows.filter((r: any) => r.kind === 'cold'); return `As of ${d}, the observed leakage: cold campaigns confirmed ${cold.reduce((s: number, r: any) => s + Number(r.confirmed ?? 0), 0)} [D] deal(s) across ${cold.length} campaigns, and follow-ups after the first touch got no positive replies [D]. The data shows where deals stall; it does not show why a brand did not reply, so I will not give causes. More certain with: sponsor feedback.`; } },
  { id: 'E17', match: /five extra hours|5 extra hours|extra hours/i,
    calls: (d) => [{ name: 'get_monday_brief', args: { as_of: d } }],
    reply: (d, res) => { const rows = (res('get_monday_brief')?.rows ?? []).filter((r: any) => r.section === 'action'); return `As of ${d}, I rank actions by the cash before the fest that depends on each one. With only a few extra hours, compare expected cash per hour [G], with urgency (days to the next T-marker) as the tie-break. In rank order: ${rows.slice(0, 3).map((r: any) => r.title).join('; ')}. Hours are the effort model from previous fest sponsorship experience [G]. More certain with: each owner's real availability.`; } },
  { id: 'E18', match: /unlikely to close|won.t close in time|close in time/i,
    calls: (d) => [{ name: 'get_forecast', args: { as_of: d } }, { name: 'list_opportunities', args: { as_of: d, open_only: true } }],
    reply: (d, res) => { const deals = (res('get_forecast')?.rows ?? []).slice().sort((a: any, b: any) => Number(a.p_close_by_event) - Number(b.p_close_by_event)); return `As of ${d}, the open deals least likely to close by the event are ${deals.slice(0, 3).map((x: any) => `${x.brand_name} (${x.p_close_by_event})`).join(', ')}. Assumptions: p(close in time) = shrunk rate x stage factor [A] x time factor, and stage age; these are planning assumptions, not calibrated predictions. More certain with: sponsor intent.`; } },
  { id: 'E19', match: /inbound spend|spend more on inbound|increase inbound/i,
    calls: (d) => [{ name: 'get_initiatives', args: { as_of: d } }, { name: 'get_budgets', args: { as_of: d } }],
    reply: (d, res) => { const i = (res('get_initiatives')?.rows ?? []).find((x: any) => /inbound/i.test(String(x.name))); return `As of ${d}, the inbound bet reads ${i?.flag ?? 'no flag'} against the rule: scale at 2+ a week, change at 1 to under 2, stop under 1 for 3 weeks; there is a minimum sample before any verdict (insufficient data until 3 weeks) and a Rs 5,000 [A] budget. This is a 2025 backtest; a 2026 pilot is needed to confirm. More certain with: 2026 inbound results.`; } },
  { id: 'E20', match: /why did the forecast (decline|drop|fall|go down)|forecast declined/i,
    calls: (d) => [{ name: 'explain_change', args: { date_a: addDays(d, -7), date_b: d } }, { name: 'get_forecast', args: { as_of: d } }],
    reply: (d, res) => `Comparing ${addDays(d, -7)} with ${d}: ${(res('explain_change')?.rows ?? []).length} changes recorded between the two snapshots [D]; the forecast now is ${res('get_forecast')?.forecast?.projected_confirmed} projected deals [A]. I name only what changed in the data. More certain with: the reasons behind each stage change.` },
  { id: 'E21', match: /gold uptake|add.?on uptake|does gold|uptake proves/i,
    calls: (d) => [{ name: 'get_initiatives', args: { as_of: d } }, { name: 'get_deal_stats', args: { as_of: d, group_by: 'support_type' } }],
    reply: (d) => `As of ${d}: uptake alone does not prove success. The add-ons rule also needs the guardrails: average cash deal of Rs 1.0L or more, cash per proposal and fulfilment margin, with a minimum of 15 offers before any verdict (insufficient data until then). 2025 has no add-ons, so this is a 2025 backtest only. More certain with: 2026 pilot cash and margin.` },
  { id: 'E27', match: /collection (at |is |falls? to |drops? to )?90|90% collection/i,
    calls: () => [{ name: 'run_plan_scenario', args: { overrides: { prefest_collection_base: 0.9 } } }],
    reply: (d, res) => `Hypothetical only (nothing was saved): with 90% [A] collected before the fest the Base scenario gives ${res('run_plan_scenario')?.answer_with?.Base?.cash_before_fest_lakh} lakh [A]. Payments are simulated. More certain with: real collection records.` },
  { id: 'E29', match: /manager.*(opinion|think|feel)|personal opinion/i,
    calls: () => [{ name: 'describe_schema', args: {} }],
    reply: () => `The data cannot answer this: no field records anyone's opinion, so it is unknown. More certain with: a recorded decision or a survey.` },
  { id: 'E26 why', match: /^(and )?why( is that| is it| was that)?\??$|why .*(worst|that one)/i,
    calls: (d, history) => {
      const prev = history.flatMap((c) => c.parts).filter((p) => p.functionResponse?.name === 'compare_campaigns').map((p) => (p.functionResponse!.response as any)?.result?.rows ?? []).pop() ?? [];
      const worst = [...prev].sort((a: any, b: any) => Number(a.confirmed_value_inr) - Number(b.confirmed_value_inr))[0];
      return [{ name: 'get_reply_rates_by_touch', args: { as_of: asOfFrom(history), campaign_id: worst?.sponsor_campaign_id ?? 'SC01' } }];
    },
    reply: (d, res) => `Staying on the same campaign as above (as of ${d}): its reply and positive-reply rates by touch are in the tool result [D]. This shows where it leaks, not why brands did not reply. More certain with: sponsor feedback.` },
  { id: 'E26 worst', match: /worst campaign|weakest campaign/i,
    calls: (d) => [{ name: 'compare_campaigns', args: { as_of: d } }],
    reply: (d, res) => { const rows = (res('compare_campaigns')?.rows ?? []).slice().sort((a: any, b: any) => Number(a.confirmed_value_inr) - Number(b.confirmed_value_inr)); return `As of ${d}, the campaign with the lowest confirmed value is ${rows[0]?.campaign_name} (${rows[0]?.sponsor_campaign_id}) [D]. Ask why and I will look at the same campaign. More certain with: sponsor feedback.`; } },
  // ---- earlier rules ----
  { match: /7.day|proposal within|seven.day|why are .* qualified brands missing/i, calls: (d) => [{ name: 'diagnose_partnership_gap', args: { as_of: d } }] },
  { match: /what changed|since 1 mar|between/i, calls: (d) => [{ name: 'explain_change', args: { date_a: '2025-03-01', date_b: d } }] },
  { match: /idle/i, calls: (d) => [{ name: 'list_idle_qualified', args: { as_of: d } }] },
  { match: /cold/i, calls: (d) => [{ name: 'compare_campaigns', args: { as_of: d } }] },
  { match: /warm partner introductions|campaign/i, calls: (d) => [{ name: 'compare_campaigns', args: { as_of: d } }] },
  { match: /collect(ion|ed)? .*60|60% collection/i, calls: () => [{ name: 'run_plan_scenario', args: { overrides: { prefest_collection_base: 0.6 } } }] },
  { match: /actual cash|cash in hand|cash/i, calls: (d) => [{ name: 'get_cash_position', args: { as_of: d } }, { name: 'describe_schema', args: {} }] },
  { match: /forecast|chance|likely/i, calls: (d) => [{ name: 'get_forecast', args: { as_of: d } }, { name: 'list_opportunities', args: { as_of: d, open_only: true } }] },
];

function asOfFrom(history: Content[]): string {
  const f = history.flatMap((c) => c.parts).find((p) => p.functionCall?.args && typeof (p.functionCall.args as any).as_of === 'string');
  return String((f?.functionCall?.args as any)?.as_of ?? '2025-03-15');
}

export function mockSession(asOf: string) {
  return {
    model: () => 'mock-analyst',
    async gen(history: Content[], round: number, opts?: { onText?: (t: string) => void }): Promise<{ parts: Part[]; model: string }> {
      // A streamed request gets the scripted reply through onText too, so the live rendering can be tried without a provider.
      const say = (text: string) => { opts?.onText?.(`${text}\n`); return { parts: [{ text }], model: 'mock-analyst' }; };
      const q = [...history].reverse().find((c) => c.role === 'user' && c.parts.some((p) => typeof p.text === 'string'))?.parts.map((p) => p.text ?? '').join(' ') ?? '';
      if (round === 0) {
        // "[replay-tools:<json>]" replays exact tool calls (scripts/refresh-stored-answers.mjs refreshes stored answers' tool results this way).
        const replay = q.match(/\[replay-tools:([\s\S]*)\]$/);
        const rule = RULES.find((r) => r.match.test(q.replace(/\[App note:[^\]]*\]\s*/i, '').trim()));
        const calls = replay ? JSON.parse(replay[1]) as Call[] : rule ? rule.calls(asOf, history) : [{ name: 'get_targets', args: { as_of: asOf } }];
        return { parts: calls.map((c) => ({ functionCall: c })), model: 'mock-analyst' };
      }
      const last = history[history.length - 1];
      const responses = (last?.parts ?? []).filter((p) => p.functionResponse);
      const res: Res = (name) => (responses.find((p) => p.functionResponse!.name === name)?.functionResponse!.response as any)?.result;
      const rule = RULES.find((r) => r.match.test(q.replace(/\[App note:[^\]]*\]\s*/i, '').trim()));
      if (rule?.reply && !/\[replay-tools:/.test(q)) {
        try { return say(`[mock analyst] ${rule.reply(asOf, res)}`); } catch { /* fall back to the generic reply */ }
      }
      const facts = responses.map((p) => `${p.functionResponse!.name}: ${JSON.stringify(p.functionResponse!.response).slice(0, 300)}`);
      const cancelled = facts.some((f) => f.startsWith('list_tasks')) && !facts.some((f) => f.startsWith('propose_tasks'));
      return say(`[mock analyst, as of ${asOf}] ${cancelled ? 'Cancelled: no tasks were created. ' : ''}${facts.join(' | ')}`);
    },
  };
}
