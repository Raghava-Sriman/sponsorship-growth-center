// Mocked analyst for tests (LLM_MOCK=1, never on Vercel). It replaces only the model: the scripted first round asks for tools,
// the real SQL tools run exactly as in production, and the second round writes a plain reply quoting the tool results.
// So the chat checks test the tool layer, the follow-up handling and the draft/confirm flow without any live AI call.
type Part = { text?: string; functionCall?: { name: string; args: Record<string, unknown> }; functionResponse?: { name: string; response: unknown } };
type Content = { role: 'user' | 'model'; parts: Part[] };

export const mockEnabled = () => process.env.LLM_MOCK === '1' && process.env.VERCEL !== '1';

const RULES: { match: RegExp; calls: (asOf: string) => { name: string; args: Record<string, unknown> }[] }[] = [
  { match: /cancel that|never mind|don.t create/i, calls: (d) => [{ name: 'list_tasks', args: { as_of: d, open_only: true } }] },
  { match: /follow.?up tasks|create tasks|draft tasks/i, calls: (d) => [{ name: 'list_idle_qualified', args: { as_of: d } }, {
    name: 'propose_tasks', args: { tasks: [
      { title: 'Send proposal to an idle warm brand', owner_id: 'T02', initiative_id: 'B2' },
      { title: 'Follow up with a second idle warm brand', owner_id: 'T03', initiative_id: 'B2' },
    ] } }] },
  { match: /7.day|proposal within|seven.day|why are .* qualified brands missing/i, calls: (d) => [{ name: 'diagnose_partnership_gap', args: { as_of: d } }] },
  { match: /what changed|since 1 mar|between/i, calls: (d) => [{ name: 'explain_change', args: { date_a: '2025-03-01', date_b: d } }] },
  { match: /idle/i, calls: (d) => [{ name: 'list_idle_qualified', args: { as_of: d } }] },
  { match: /cold/i, calls: (d) => [{ name: 'compare_campaigns', args: { as_of: d } }] },
  { match: /warm partner introductions|campaign/i, calls: (d) => [{ name: 'compare_campaigns', args: { as_of: d } }] },
  { match: /collect(ion|ed)? .*60|60% collection/i, calls: () => [{ name: 'run_plan_scenario', args: { overrides: { prefest_collection_base: 0.6 } } }] },
  { match: /actual cash|cash in hand|cash/i, calls: (d) => [{ name: 'get_cash_position', args: { as_of: d } }, { name: 'describe_schema', args: {} }] },
  { match: /forecast|chance|likely/i, calls: (d) => [{ name: 'get_forecast', args: { as_of: d } }, { name: 'list_opportunities', args: { as_of: d, open_only: true } }] },
];

export function mockSession(asOf: string) {
  return {
    model: () => 'mock-analyst',
    async gen(history: Content[], round: number): Promise<{ parts: Part[]; model: string }> {
      if (round === 0) {
        const q = [...history].reverse().find((c) => c.role === 'user' && c.parts.some((p) => typeof p.text === 'string'))?.parts.map((p) => p.text ?? '').join(' ') ?? '';
        // "[replay-tools:<json>]" replays exact tool calls (scripts/refresh-stored-answers.mjs refreshes stored answers' tool results this way).
        const replay = q.match(/\[replay-tools:([\s\S]*)\]$/);
        const rule = RULES.find((r) => r.match.test(q));
        const calls = replay ? JSON.parse(replay[1]) as { name: string; args: Record<string, unknown> }[] : rule ? rule.calls(asOf) : [{ name: 'get_targets', args: { as_of: asOf } }];
        return { parts: calls.map((c) => ({ functionCall: c })), model: 'mock-analyst' };
      }
      const last = history[history.length - 1];
      const facts = (last?.parts ?? []).filter((p) => p.functionResponse).map((p) => `${p.functionResponse!.name}: ${JSON.stringify(p.functionResponse!.response).slice(0, 300)}`);
      const cancelled = facts.some((f) => f.startsWith('list_tasks')) && !facts.some((f) => f.startsWith('propose_tasks'));
      return { parts: [{ text: `[mock analyst, as of ${asOf}] ${cancelled ? 'Cancelled: no tasks were created. ' : ''}${facts.join(' | ')}` }], model: 'mock-analyst' };
    },
  };
}
