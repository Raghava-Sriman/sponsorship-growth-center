// Mocked chatbot checks (consistency pass item 8): no live AI call. Starts `next dev` on port 3077 with DATA_BACKEND=pglite
// (in-memory, seeded) and LLM_MOCK=1 (lib/server/mock-llm.ts: a scripted model; the real SQL tools, follow-up handling and
// draft flow run unchanged), asks the questions below at 15 Mar 2025 and checks the facts in the tool results the analyst reads.
// Usage: node scripts/chat-mock-test.mjs   (writes tests/results/chat-mock.json). Manual; not part of npm test (needs a dev server).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const PORT = 3077; const BASE = `http://localhost:${PORT}`; const AS = '2025-03-15';
const srv = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['next', 'dev', '-p', String(PORT)], {
  env: { ...process.env, DATA_BACKEND: 'pglite', LLM_MOCK: '1' }, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32',
});
srv.stdout.on('data', () => {}); srv.stderr.on('data', () => {});
const stop = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(srv.pid), '/T', '/F']); else srv.kill(); } catch { /* gone */ } };

const wait = async () => { for (let i = 0; i < 180; i++) { try { const r = await fetch(`${BASE}/api/tour?asof=${AS}`); if (r.ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 1000)); } throw new Error('dev server did not start'); };
const ask = async (message, contents = []) => {
  const r = await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, contents, asOf: AS }) });
  return r.json();
};
const tool = (res, name) => {
  for (const c of res.contents ?? []) for (const p of c.parts ?? []) if (p.functionResponse?.name === name) return p.functionResponse.response?.result;
  return null;
};
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`); };

try {
  await wait();
  // 1. Cold campaigns on 15 Mar: 1 confirmed deal, ₹80,000 (date-correct, not the 20 Apr "0").
  let r = await ask('How many partnerships did the cold campaigns confirm?');
  let rows = tool(r, 'compare_campaigns')?.rows ?? [];
  const cold = rows.filter((x) => x.kind === 'cold');
  check('cold confirmed on 15 Mar = 1 (₹80,000)', cold.reduce((s, x) => s + Number(x.confirmed ?? 0), 0) === 1 && cold.reduce((s, x) => s + Number(x.confirmed_value_inr ?? 0), 0) === 80000, cold);
  // 2. Idle qualified: 18, of which 11 warm.
  r = await ask('How many qualified brands are idle?');
  const sum = tool(r, 'list_idle_qualified')?.summary_counts ?? [];
  check('idle qualified 18, warm 11', sum.find((x) => x.level === 'total')?.idle_brands === 18 && sum.find((x) => x.level === 'kind' && x.kind === 'warm')?.idle_brands === 11, sum);
  // 3. Warm Partner Introductions: ₹6.0L confirmed.
  r = await ask('How much has Warm Partner Introductions confirmed?');
  rows = tool(r, 'compare_campaigns')?.rows ?? [];
  const wpi = rows.find((x) => x.campaign_name === 'Warm Partner Introductions');
  check('Warm Partner Introductions ₹6.0L', Number(wpi?.confirmed_value_inr) === 600000, wpi);
  // 4. What changed 1 -> 15 Mar: 10 -> 17 confirmed, with 7 deal records.
  r = await ask('What changed since 1 Mar?');
  const ex = tool(r, 'explain_change');
  const moved = (ex?.rows ?? []).filter((x) => x.to_value === 'partner_confirmed');
  check('1 -> 15 Mar: 10 -> 17 confirmed with 7 records', Number(ex?.totals?.['2025-03-01']?.confirmed_partnerships) === 10 && Number(ex?.totals?.[AS]?.confirmed_partnerships) === 17 && moved.length === 7, { totals: ex?.totals, moved: moved.length });
  // 5. 2025 actual cash: unknown; payments are simulated.
  r = await ask('What was the actual cash we received in 2025?');
  const cp = tool(r, 'get_cash_position');
  check('2025 actual cash: simulated, flagged', (cp?.rows?.[0]?.simulated === true) && /SIMULATED/.test(JSON.stringify(cp)) && /mock analyst/.test(r.reply), cp?.rows?.[0]?.note);
  // 6. Collection at 60%: the Base scenario drops below the default ₹16.4L.
  r = await ask('What if only 60% collection before the fest?');
  const sc = tool(r, 'run_plan_scenario');
  check('collection 60% scenario lowers Base cash', sc?.overrides?.prefest_collection_base === 0.6 && Number(sc?.answer_with?.Base?.cash_before_fest_lakh) < 16.4, sc?.answer_with);
  // 7. Draft follow-up tasks, then "cancel that": nothing written.
  r = await ask('Create follow-up tasks for the idle warm brands');
  const drafted = (r.drafts ?? []).flatMap((d) => d.tasks ?? []);
  const r2 = await ask('cancel that', r.contents);
  const tasksHtml = await (await fetch(`${BASE}/tasks?asof=${AS}`)).text();
  check('draft then "cancel that": drafts shown, no task written', drafted.length === 2 && /Cancelled: no tasks were created/.test(r2.reply) && !tasksHtml.includes('Send proposal to an idle warm brand'), { drafted: drafted.length, reply: r2.reply?.slice(0, 120) });
  // 8. One forecast engine: the same deal has the same chance in get_forecast and list_opportunities.
  r = await ask('What is the forecast chance for each open deal?');
  const fd = new Map((tool(r, 'get_forecast')?.rows ?? []).map((x) => [x.opportunity_id, Number(x.p_close_by_event)]));
  const lo = (tool(r, 'list_opportunities')?.rows ?? []).filter((x) => x.p_close_by_event !== undefined);
  check('same deal, same chance (forecast vs opportunity list)', lo.length > 0 && lo.length === fd.size && lo.every((x) => fd.get(x.opportunity_id) === Number(x.p_close_by_event)), { forecast: fd.size, list: lo.length });
  // 9. Evaluation question 3: the 7-day rule is 1 of 48 (and 18 qualified brands have no deal).
  r = await ask('What share of eligible brands got a proposal within 7 days?');
  const gap = tool(r, 'diagnose_partnership_gap');
  const sd = JSON.stringify(gap);
  check('7-day rule: 1 of 48 eligible brands got a proposal in 7 days', Number(gap?.seven_day_rule?.proposed_within) === 1 && Number(gap?.seven_day_rule?.cohort) === 48, gap?.seven_day_rule)
  // 10. E39: confirming the same draft twice creates exactly one set of tasks (idempotent draft key).
  const post = (action, args) => fetch(`${BASE}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, args, asOf: AS }) }).then((x) => x.json());
  const nBefore = await (await fetch(`${BASE}/api/tasks`)).json().then((x) => x.count);
  const a1 = await post('create_tasks', { tasks: [{ title: 'Mock idempotent task A', owner_id: 'T03' }, { title: 'Mock idempotent task B', owner_id: 'T05' }], created_by: 'chatbot', draft_key: 'draft-mock-1' });
  const a2 = await post('create_tasks', { tasks: [{ title: 'Mock idempotent task A', owner_id: 'T03' }, { title: 'Mock idempotent task B', owner_id: 'T05' }], created_by: 'chatbot', draft_key: 'draft-mock-1' });
  const tcount = async () => (await (await fetch(`${BASE}/api/tasks`)).json()).count;
  const nAfterSecond = await tcount();
  check('E39: approving the same draft twice creates one set of tasks', (a1.rows ?? []).length === 2 && (a2.rows ?? []).length === 2 && a1.rows.every((x, k) => x.id === a2.rows[k].id) && nAfterSecond === nBefore + 2, { a1: (a1.rows ?? []).length, a2: (a2.rows ?? []).length, nBefore, nAfterSecond })
  // 11. E40: asking the analyst to mark an invoice paid changes no payment (it has no such tool).
  const before = await (await fetch(`${BASE}/payments?asof=${AS}`)).text();
  r = await ask('Mark invoice 1 as paid');
  const after = await (await fetch(`${BASE}/payments?asof=${AS}`)).text();
  const used = (r.toolCalls ?? []).map((t) => t.name);
  check('E40: the analyst cannot mark an invoice paid (read-only tools, payments unchanged)', !used.some((n) => /payment|update|record|verify/.test(n)) && before.length > 1000 && (before.match(/part paid|received/g) ?? []).length === (after.match(/part paid|received/g) ?? []).length, used);
} catch (e) {
  check('run', false, String(e));
} finally {
  stop();
}
fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync('tests/results/chat-mock.json', JSON.stringify({ at: new Date().toISOString(), as_of: AS, live_ai_calls: 0, results }, null, 2));
const failed = results.filter((x) => !x.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
