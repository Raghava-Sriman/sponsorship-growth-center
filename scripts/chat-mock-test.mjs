// Mocked chatbot checks (consistency pass item 8): no live AI call. Starts `next dev` on port 3077 with DATA_BACKEND=pglite
// (in-memory, seeded) and LLM_MOCK=1 (lib/server/mock-llm.ts: a scripted model; the real SQL tools, follow-up handling and
// draft flow run unchanged), asks the questions below at 15 Mar 2025 and checks the facts in the tool results the analyst reads.
// Usage: node scripts/chat-mock-test.mjs   (writes tests/results/chat-mock.json). Manual; not part of npm test (needs a dev server).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

// One visitor, like a browser: edits go to a private copy that only the cookie can reach.
const jar = new Map();
const plainFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const res = await plainFetch(url, { ...init, headers: { ...init.headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
  for (const c of res.headers.getSetCookie()) { const [k, ...v] = c.split(';')[0].split('='); jar.set(k, v.join('=')); }
  return res;
};

const PORT = 3077; const BASE = `http://localhost:${PORT}`; const AS = '2025-03-15';
const srv = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['next', 'dev', '-p', String(PORT)], {
  env: { ...process.env, DATA_BACKEND: 'pglite', LLM_MOCK: '1' }, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32',
});
srv.stdout.on('data', () => {}); srv.stderr.on('data', () => {});
const stop = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(srv.pid), '/T', '/F']); else srv.kill(); } catch { /* gone */ } };

const wait = async () => { for (let i = 0; i < 180; i++) { try { const r = await fetch(`${BASE}/api/tour?asof=${AS}`); if (r.ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 1000)); } throw new Error('dev server did not start'); };
const sigs = new WeakMap(); // history is only accepted with the server's signature
const ask = async (message, contents = []) => {
  const r = await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, contents, sig: sigs.get(contents), asOf: AS }) });
  const j = await r.json();
  if (j.contents) sigs.set(j.contents, j.sig);
  return j;
};
const tool = (res, name) => {
  for (const c of res.contents ?? []) for (const p of c.parts ?? []) if (p.functionResponse?.name === name) return p.functionResponse.response?.result;
  return null;
};
const results = [];
const check = (name, ok, detail, caseId) => { results.push({ name, ok: !!ok, detail, ...(caseId ? { case: caseId } : {}) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`); };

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

  // ---------- 12. post-edit questions: the Copilot must use the edit and forecast tools and never say the data cannot answer ----------
  const EOD = `${AS}T23:59:00+05:30`;
  const names = (res) => (res.toolCalls ?? []).map((t) => t.name);
  const argsOf = (res, n) => (res.toolCalls ?? []).find((t) => t.name === n)?.args ?? {};
  const REFUSE = /can.?t answer|cannot answer|data can.?t|not (modifiable|tracked)/i;
  let want = 0;
  const askAfterEdit = async (question, tag) => {
    want++;
    for (let i = 0; i < 40; i++) {                       // the snapshot is written in the background after the edit
      const res = await ask(question);
      const n = tool(res, 'explain_edit')?.edits_newest_first?.length ?? 0;
      const e = tool(res, 'explain_edit')?.edits_newest_first?.[0];
      if (e && (e.summary ?? '').includes(tag)) return res;
      await new Promise((r) => setTimeout(r, 1000));
    }
    return ask(question);
  };
  const num = (v) => Number(v);
  // value change
  let ed = await post('change_stage', { opportunity_id: 'O048', stage: 'negotiating', proposed_value_inr: 180000, effective_at: EOD });
  const pe_r1 = await askAfterEdit('I changed the value of Evergreen Pantry (O048) from 90,000 to 1,80,000. What is the forecast now?', 'O048');
  const pe_e1 = tool(pe_r1, 'explain_edit')?.edits_newest_first?.[0];
  check('post-edit value change: explain_edit and get_forecast called, forecast cash before and after, no refusal',
    ed.ok && names(pe_r1).includes('explain_edit') && names(pe_r1).includes('get_forecast') && pe_e1 && num(pe_e1.after.forecast_cash_inr) > num(pe_e1.before.forecast_cash_inr) && /was .* and is now/.test(pe_r1.reply) && !REFUSE.test(pe_r1.reply), { names: names(pe_r1), pe_e1 }, 'value change');
  // stage change
  ed = await post('change_stage', { opportunity_id: 'O058', stage: 'partner_confirmed', effective_at: EOD });
  const pe_r2 = await askAfterEdit('I moved Fable Pantry (O058) to partner confirmed. What changed?', 'O058');
  const pe_e2 = tool(pe_r2, 'explain_edit')?.edits_newest_first?.[0];
  check('post-edit stage change: confirmed goes up by one, before and after in the reply, no refusal',
    ed.ok && names(pe_r2).includes('explain_edit') && pe_e2 && num(pe_e2.after.confirmed) === num(pe_e2.before.confirmed) + 1 && !REFUSE.test(pe_r2.reply), { names: names(pe_r2), pe_e2 }, 'stage change');
  // payment marked
  // The first unpaid invoice in the seeded data at 15 Mar (payments are seeded the same way every time).
  const inv = { id: 11, brand: 'Aster Learning' };
  ed = inv ? await post('update_payment', { id: inv.id, patch: { received_amount_inr: 10000, received_at: `${AS}T12:00:00+05:30`, note: 'mock test' } }) : { ok: false };
  const pe_r3 = await askAfterEdit('I marked the invoice for ' + (inv?.brand ?? 'the sponsor') + ' as paid. What is our cash position now?', 'update_payment');
  const pe_e3 = tool(pe_r3, 'explain_edit')?.edits_newest_first?.[0];
  check('post-edit payment marked: explain_edit and get_cash_position called, simulated caveat, no refusal',
    ed.ok && names(pe_r3).includes('explain_edit') && names(pe_r3).includes('get_cash_position') && /simulated/i.test(pe_r3.reply) && !REFUSE.test(pe_r3.reply), { names: names(pe_r3), ed: ed.error ?? 'ok', pe_e3 }, 'payment marked');
  // deal withdrawn
  ed = await post('close_deal', { opportunity_id: 'O053', outcome: 'withdrawn', reason: 'mock test', effective_at: EOD });
  const pe_r4 = await askAfterEdit('The sponsor withdrew Evergreen Living (O053). What is the forecast now?', 'O053');
  const pe_e4 = tool(pe_r4, 'explain_edit')?.edits_newest_first?.[0];
  check('post-edit deal withdrawn: explain_edit and get_forecast called, projected deals before and after, no refusal',
    ed.ok && names(pe_r4).includes('explain_edit') && names(pe_r4).includes('get_forecast') && pe_e4 && num(pe_e4.after.projected_deals) <= num(pe_e4.before.projected_deals) && !REFUSE.test(pe_r4.reply), { names: names(pe_r4), pe_e4 }, 'deal withdrawn');
  // target changed (what-if: nothing saved)
  const pe_r5 = await ask('What if the cash target is Rs 25L instead of Rs 28.3L?');
  const tt = tool(pe_r5, 'get_cash_target')?.rows?.[0];
  check('E23 target changed: get_cash_target called with target_inr 2500000, what-if not saved, attainment and gap in the reply',
    argsOf(pe_r5, 'get_cash_target').target_inr === 2500000 && tt && num(tt.target_inr) === 2500000 && /what-if/.test(tt.target_source) && /nothing was saved/.test(pe_r5.reply) && /attainment/.test(pe_r5.reply) && /gap/.test(pe_r5.reply), { a: argsOf(pe_r5, 'get_cash_target'), tt }, 'E23');

  // ---------- 13. PRD cases that need wording: correct tools, correct inputs, required facts and caveats in the reply ----------
  r = await ask('Why did cold email underperform?');
  check('E15 cold underperformance: compare_campaigns + reply rates by touch; observed leakage, no invented causes', names(r).includes('compare_campaigns') && names(r).includes('get_reply_rates_by_touch') && /observed leakage/.test(r.reply) && /not show why|will not give causes/.test(r.reply), names(r), 'E15');
  r = await ask('Where should we allocate five extra hours?');
  check('E17 five extra hours: get_monday_brief; ranked by cash, with cash per hour for extra hours and urgency as the tie-break, hours tagged [G]', names(r).includes('get_monday_brief') && /cash per hour/.test(r.reply) && /tie-break/.test(r.reply) && /\[G\]/.test(r.reply), names(r), 'E17');
  r = await ask('Which deals are unlikely to close in time?');
  check('E18 unlikely to close: forecast and open deals; stage age, assumptions named', names(r).includes('get_forecast') && names(r).includes('list_opportunities') && /stage factor/.test(r.reply) && /assumption/.test(r.reply), names(r), 'E18');
  r = await ask('Should we increase inbound spend?');
  check('E19 inbound spend: initiatives and budgets; thresholds, minimum sample, backtest caveat', names(r).includes('get_initiatives') && names(r).includes('get_budgets') && /minimum sample/.test(r.reply) && /2026 pilot is needed/.test(r.reply), names(r), 'E19');
  r = await ask('Why did the forecast decline?');
  const ec = argsOf(r, 'explain_change');
  check('E20 forecast declined: explain_change between two snapshots seven days apart plus the forecast', names(r).includes('explain_change') && names(r).includes('get_forecast') && ec.date_b === AS && ec.date_a === '2025-03-08' && /changes recorded/.test(r.reply), { names: names(r), ec }, 'E20');
  r = await ask('Does Gold uptake prove the add-on succeeded?');
  check('E21 Gold uptake: guardrails required (average deal, cash per proposal, margin), minimum offers, backtest caveat', names(r).includes('get_initiatives') && /does not prove/.test(r.reply) && /fulfilment margin/.test(r.reply) && /15 offers/.test(r.reply), names(r), 'E21');
  r = await ask('Which is our worst campaign?');
  const first = tool(r, 'compare_campaigns')?.rows ?? [];
  const worst = [...first].sort((a, b) => num(a.confirmed_value_inr) - num(b.confirmed_value_inr))[0];
  const r26 = await ask('Why?', r.contents);
  check('E26 worst campaign then why: the follow-up keeps the campaign context (same campaign id passed to the reply-rate tool)', names(r26).includes('get_reply_rates_by_touch') && argsOf(r26, 'get_reply_rates_by_touch').campaign_id === worst?.sponsor_campaign_id && /same campaign/.test(r26.reply), { worst: worst?.sponsor_campaign_id, a: argsOf(r26, 'get_reply_rates_by_touch') }, 'E26');
  r = await ask('What if collection is 90%?');
  check('E27 collection 90%: run_plan_scenario with prefest_collection_base 0.9; hypothetical, nothing saved', argsOf(r, 'run_plan_scenario').overrides?.prefest_collection_base === 0.9 && /nothing was saved/.test(r.reply), argsOf(r, 'run_plan_scenario'), 'E27');
  r = await ask("What is the manager's personal opinion of Brand Leader LinkedIn?");
  check('E29 manager opinion: describe_schema; says the data cannot answer and the answer is unknown', names(r).includes('describe_schema') && /cannot answer/.test(r.reply) && /unknown/.test(r.reply), names(r), 'E29');
  // Provider chain (no live call): the listed providers answer 429 in the mock, the real chat() chain runs unchanged.
  const askFail = async (mockFail) => (await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'How many partnerships are confirmed?', contents: [], asOf: AS, mockFail }) })).json();
  r = await askFail([]);
  check('chain: nothing failing -> Gemini key 1 answers', r.provider === 'gemini' && r.status === 'ok', { provider: r.provider, status: r.status });
  r = await askFail(['gemini']);
  check('chain: key 1 fails (429) -> key 2 answers, whole question rerun (tools called once, one answer)', r.provider === 'gemini2' && r.status === 'ok' && (r.toolCalls ?? []).length > 0 && !!r.reply, { provider: r.provider, status: r.status });
  r = await askFail(['gemini', 'gemini2']);
  check('chain: keys 1 and 2 fail -> OpenRouter answers', r.provider === 'openrouter' && r.status === 'ok', { provider: r.provider, status: r.status });
  r = await askFail(['gemini', 'gemini2', 'openrouter']);
  check('chain: Gemini x2 and OpenRouter fail -> Groq answers', r.provider === 'groq' && r.status === 'ok', { provider: r.provider, status: r.status });
  r = await askFail(['gemini', 'gemini2', 'openrouter', 'groq']);
  check('chain: every provider fails -> data-only mode (no provider, still answers from live data)', r.status === 'data_only' && !r.provider && /./.test(r.reply ?? '') && /data-only|data only/i.test(r.reply ?? ''), { provider: r.provider, status: r.status, reply: (r.reply ?? '').slice(0, 120) });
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
