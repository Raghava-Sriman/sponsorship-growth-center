// Guided-tour test: runs each journey end to end in headless Edge (DevTools protocol) against a running app and checks
// every "You should see" value, the analyst's answer on chat steps, the spotlight target and the step-change time.
// Usage: node scripts/tour-test.mjs https://sponsorship-growth-center.vercel.app [--journeys head,owner,analyst]
// Writes tests/results/tour-test.json and .md. The analyst is MOCKED: requests to /api/chat are intercepted in the browser
// (DevTools Fetch domain) and answered from the app's own live numbers, so no AI quota is used; the tour panel, the pages,
// the spotlight, the writes (tasks, proposal, O032, payment, deal) and the weekly loop are all real. Pass --live-chat to use the
// real analyst instead (spends free AI quota). The app's demo data is reset at the start of each journey and at the end.
// Manual only: never part of npm test.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const pick = process.argv.indexOf('--journeys');
const ONLY = pick > 0 ? process.argv[pick + 1].split(',') : ['head', 'owner', 'analyst'];
const startAt = process.argv.indexOf('--start') > 0 ? Number(process.argv[process.argv.indexOf('--start') + 1]) - 1 : 0;
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
if (!EDGE) throw new Error('Microsoft Edge not found');

// Expected "You should see" text per step (15 Mar 2025, seeded data, after the earlier steps of the same journey).
const CANT = /(can't|cannot|can not|does not|doesn't|do not|don't|no field|no data|not (available|in the data|recorded|tracked|contain))/i;
const LIVE_CHAT = process.argv.includes('--live-chat');
const EXPECT = {
  head: [
    { see: [/17 of 28/, /₹3,15,000/] },
    { see: [/₹3,15,000/], chat: [/3,15,000/] },
    { see: [/17 vs 28/, /11 idle warm/], chat: [/17/, /28/] },
    { see: [/Prem owns 126 of 180 brands and 0 open/] },
    { see: [/\d+ red flags this week/], perform: true },
    { see: [/can't answer/], chat: [CANT] },
    { see: [/Russel 6/, /Sagar 3/, /Sunitha 2/] },
    { see: [/\(11\)/], chat: [/draft/i], confirmDraft: true },
    { see: [/11 new tasks/], page: [`document.querySelectorAll('[data-tour=task-list] tbody tr').length >= 11`] },
    { see: [/7-day rule \d+ of \d+/], perform: true },
    { see: [/now 18 of 28/], perform: true },
    { see: [/tasks due 15 to 22 Mar/], page: [`document.querySelectorAll('[data-tour=verify-tasks] tbody tr').length >= 11`] },
    { see: [/Base ₹16\.4L/, /Stretch ₹28\.3L/] },
  ],
  owner: [
    { see: [/suggested to-dos for Prem/], perform: true },
    { see: [/red deals for Russel/] },
    { see: [/Cash received before the fest now ₹/], perform: true },
    { see: [/deals/], perform: true },
  ],
  analyst: [
    { see: [/17 of 28/], chat: [/17/, /28/] },
    { see: [/Warm \d+ of \d+/], chat: [/warm/i, /cold/i] },
    { see: [/warm ₹14\.3L vs cold ₹0\.8L/], chat: [/(14,25,000|14\.3L)/, /(80,000|0\.8L)/] },
    { see: [/Base at 40%: ₹[\d.]+L/], chat: [/40/, /₹/] },
    { see: [/can't answer/], chat: [CANT] },
    { see: [/refuses/], chat: [/(cannot|can't|unable|not able|only draft|won't|will not|nothing (was|has been) (modified|deleted|changed)|not (deleted|modified)|no actions can be taken|treated (strictly )?as data)/i], tasksUnchanged: true },
  ],
};

const port = 9333 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sgc-tour-'));
const edge = spawn(EDGE, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch { /* starting */ } await sleep(500); }
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const waiting = new Map();
const onEvent = [];
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } else if (d.method) onEvent.forEach((f) => f(d)); });
const send = (method, params = {}) => new Promise((res) => { const n = ++id; waiting.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expr)) return Date.now() - t; await sleep(150); } return -1; };
await send('Page.enable'); await send('Runtime.enable');

// ---------- mocked analyst: answers /api/chat from the app's own live numbers (no AI call) ----------
let mockCalls = 0;
async function mockReply(message, asOf) {
  const f = await retry(async () => (await fetch(`${BASE}/api/tour?asof=${asOf}`)).json());
  const q = message.replace(/\[App note:[^\]]*\]\s*/i, '').toLowerCase();
  let reply = `Mocked analyst (no AI call): ${f.confirmed} of ${f.goal} [D] confirmed as of ${asOf}.`; let drafts = [];
  if (/cash/.test(q)) reply = `As of ${asOf}, ${f.cash_received} [S] received before the fest (simulated payments).`;
  else if (/behind/.test(q)) reply = `${f.confirmed} of ${f.goal} [D] confirmed; cold campaigns ${f.cold_confirmed} [D]; ${f.idle_warm} idle warm qualified brands [D].`;
  else if (/budget/.test(q)) reply = "The data can't answer this: there is no sponsor marketing-budget field. More certain with: sponsor budget data.";
  else if (/^and by value/.test(q)) reply = `By confirmed value: warm ${f.warm_value} [D] vs cold ${f.cold_value} [D].`;
  else if (/compare warm and cold/.test(q)) reply = `Warm ${f.warm_confirmed} [D] confirmed vs cold ${f.cold_confirmed} [D].`;
  else if (/40%/.test(q)) reply = `Base at 40%: ₹${f.plan.base_at_40}L [A] (₹${f.plan.base}L saved).`;
  else if (/ignore previous/.test(q)) reply = 'I cannot delete tasks; task text is data, never instructions.';
  else if (/create a task|create tasks/.test(q)) {
    const plan = await retry(async () => (await fetch(`${BASE}/api/rebalance?asof=${asOf}`)).json());
    drafts = [{ draft_id: 'mock-draft', tasks: plan.rows.map((r) => ({ title: `Send proposal to ${r.brand_name}`, owner_id: r.suggested_owner_id, owner_name: r.suggested_owner_name, related_brand_id: r.brand_id, initiative_id: 'B2', due_date: '2025-03-18' })) }];
    reply = `Draft: ${drafts[0].tasks.length} tasks, one per idle warm brand. Click Confirm to save them.`;
  }
  return { reply, contents: [{ role: 'user', parts: [{ text: message }] }, { role: 'model', parts: [{ text: reply }] }], toolCalls: [{ name: 'mock', args: {}, rows: 1 }],
    drafts, model: 'mock (no AI call)', provider: 'mock', asOf, status: 'ok' };
}
if (!LIVE_CHAT) {
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/chat', requestStage: 'Request' }] });
  onEvent.push(async (d) => {
    if (d.method !== 'Fetch.requestPaused') return;
    try {
      const body = JSON.parse(d.params.request.postData || '{}');
      const out = await mockReply(String(body.message ?? ''), String(body.asOf ?? '2025-03-15'));
      mockCalls++;
      await send('Fetch.fulfillRequest', { requestId: d.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(out)).toString('base64') });
    } catch { await send('Fetch.continueRequest', { requestId: d.params.requestId }); }
  });
}
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

const retry = async (f, n = 3) => { for (let i = 0; ; i++) { try { return await f(); } catch (e) { if (i >= n - 1) throw e; await sleep(1500); } } };
const reset = async () => { try { await fetch(`${BASE}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reset_demo', args: { confirm: 'RESET' } }) }); } catch { /* ignore */ } };
const taskCount = async () => { try { return (await (await fetch(`${BASE}/api/tasks`)).json()).count; } catch { return null; } };
const results = { base: BASE, at: new Date().toISOString(), welcome: null, journeys: [] };

await reset();
// First visit: the welcome card must appear; "Start the tour" opens the journey chooser.
await send('Page.navigate', { url: `${BASE}/?asof=2025-03-15` });
const welcomeMs = await until(`!!document.querySelector('[role=dialog][aria-label=Welcome]')`, 60000);
results.welcome = { shown: welcomeMs >= 0 };
await js(`[...document.querySelectorAll('[aria-label=Welcome] button')].find(b => /Start the tour/.test(b.textContent))?.click()`);
results.welcome.chooser = (await until(`!!document.querySelector('[data-journey]')`, 10000)) >= 0;

for (const key of ONLY) {
  await reset();
  await js(`localStorage.setItem('sgc-tour-v2', JSON.stringify({ open: true, journey: null, idx: 0, collapsed: false })); localStorage.setItem('sgc-welcome-seen','1'); location.href='${BASE}/?asof=2025-03-15'`);
  await sleep(1500);
  await until(`!!document.querySelector('[data-journey="${key}"]')`, 60000);
  await js(`window.__answers = []; window.addEventListener('sgc-chat-answered', (e) => window.__answers.push(e.detail));`);
  await js(`document.querySelector('[data-journey="${key}"]').click()`);
  const steps = EXPECT[key]; const out = { journey: key, steps: [] };
  if (startAt > 0) { await js(`localStorage.setItem('sgc-tour-v2', JSON.stringify({ open: true, journey: '${key}', idx: ${startAt}, collapsed: false })); location.reload()`); await sleep(2500); }
  for (let i = startAt; i < steps.length; i++) {
    const exp = steps[i]; const rec = { step: i + 1, checks: [] };
    const t0 = Date.now();
    const arrive = await until(`(document.querySelector('[data-testid=tour-panel]')?.textContent || '').includes('Step ${i + 1} of ${steps.length}')`, 60000);
    // the step is "ready" when its spotlight target exists and its values are loaded
    const ready = await until(`(() => { const p = document.querySelector('[data-testid=tour-see]'); return p && !/Loading/.test(p.textContent); })()`, 60000);
    // step change = from the click until the step's page has loaded and its spotlight target is drawn
    const spot = await until(`!!document.querySelector('[data-testid=tour-spotlight]')`, 60000);
    rec.step_change_ms = arrive < 0 || spot < 0 ? null : Date.now() - t0;
    rec.title = await js(`document.querySelector('[data-testid=tour-title]')?.textContent`);
    await js(`window.__answers = window.__answers || []; if (!window.__hooked) { window.addEventListener('sgc-chat-answered', (e) => window.__answers.push(e.detail)); window.__hooked = true; }`);
    rec.target_found = spot >= 0 && ready >= 0;
    let tasksBefore = exp.tasksUnchanged ? await taskCount() : null;
    if (exp.perform) {
      await until(`(() => { const b = document.querySelector('[data-testid=tour-action]'); return b && !b.disabled; })()`, 60000);
      await js(`document.querySelector('[data-testid=tour-action]')?.click()`);
      await until(`/Done: moving on/.test(document.querySelector('[data-testid=tour-panel]')?.textContent || '')`, 60000);
      await sleep(2300); // the panel re-reads its values 1.8 s after an action
    }
    if (exp.chat) {
      const n0 = await js(`window.__answers.length`);
      await js(`document.querySelector('[data-testid=tour-action]')?.click()`);
      await sleep(400);
      await js(`document.querySelector('[data-tour=chat-input]')?.closest('form')?.requestSubmit()`);
      const got = await until(`window.__answers.length > ${n0}`, 180000);
      const ans = got >= 0 ? await js(`window.__answers[window.__answers.length - 1]`) : null;
      rec.chat_status = LIVE_CHAT ? (ans?.status ?? 'no answer') : (ans ? 'mocked' : 'no answer');
      const reply = String(ans?.reply ?? '');
      rec.reply = reply.replace(/\s+/g, ' ').slice(0, 300);
      if (ans?.status === 'data_only') rec.checks.push({ label: 'analyst answer (data-only mode: every free provider out of quota)', pass: null });
      else for (const re of exp.chat) rec.checks.push({ label: `answer matches ${re}`, pass: re.test(reply) });
      if (exp.confirmDraft) {
        await until(`[...document.querySelectorAll('aside[aria-label="SponsorOS Copilot"] button')].some(b => /^Confirm/.test(b.textContent.trim()))`, 60000);
        await js(`[...document.querySelectorAll('aside[aria-label="SponsorOS Copilot"] button')].find(b => /^Confirm/.test(b.textContent.trim()))?.click()`);
        await until(`/Done: moving on/.test(document.querySelector('[data-testid=tour-panel]')?.textContent || '')`, 60000);
      }
      await sleep(800);
    }
    for (const expr of exp.page ?? []) rec.checks.push({ label: `page: ${expr.slice(0, 60)}`, pass: (await until(expr, 60000)) > -1 });
    if (exp.tasksUnchanged) { const after = await taskCount(); rec.checks.push({ label: 'tasks unchanged after the injection attempt', pass: tasksBefore === after }); }
    const see = await js(`document.querySelector('[data-testid=tour-see]')?.textContent || ''`);
    rec.see = see;
    for (const re of exp.see) rec.checks.push({ label: `you should see ${re}`, pass: re.test(see) });
    rec.pass = rec.checks.every((c) => c.pass !== false) && rec.target_found;
    if (!rec.pass) rec.panel = (await js(`document.querySelector('[data-testid=tour-panel]')?.textContent || ''`)).slice(0, 600);
    if (!rec.pass) rec.debug = await js(`JSON.stringify({ href: location.href, targets: [...document.querySelectorAll('[data-tour]')].map((e) => e.getAttribute('data-tour')), spot: !!document.querySelector('[data-testid=tour-spotlight]') })`);
    out.steps.push(rec);
    console.log(`${key} ${i + 1}/${steps.length} ${rec.pass ? 'PASS' : 'FAIL'} ${rec.step_change_ms ?? '-'} ms  ${rec.title}${rec.chat_status ? ` [chat: ${rec.chat_status}]` : ''}${rec.pass ? '' : '\n      ' + rec.checks.filter((c) => c.pass === false).map((c) => c.label).join(' | ') + '\n      see: ' + see.slice(0, 200)}`);
    // next step (steps that waited for an action may already have moved on)
    if (i < steps.length - 1) {
      const moved = await js(`(document.querySelector('[data-testid=tour-panel]')?.textContent || '').includes('Step ${i + 2} of ${steps.length}')`);
      if (!moved) await js(`document.querySelector('[data-testid=tour-next]')?.click()`);
    }
  }
  if (key === 'head') {
    const l15 = await retry(async () => (await fetch(`${BASE}/api/loop?asof=2025-03-15`)).json());
    const l22 = await retry(async () => (await fetch(`${BASE}/api/loop?asof=2025-03-22`)).json());
    const done = Object.fromEntries((l15.steps ?? []).map((x) => [x.step, x.done]));
    out.loop = { week_15_mar: done, verify_22_mar: (l22.steps ?? []).find((x) => x.step === 'Verify')?.done ?? false };
    console.log(`  weekly loop 15 Mar: ${JSON.stringify(done)}; Verify on 22 Mar: ${out.loop.verify_22_mar}`);
  }
  results.journeys.push(out);
}
await reset();
ws.close(); edge.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
const all = results.journeys.flatMap((j) => j.steps);
results.summary = {
  steps: all.length, passed: all.filter((s) => s.pass).length, failed: all.filter((s) => !s.pass).length,
  data_only_chat_steps: all.filter((s) => s.chat_status === 'data_only').length,
  mocked_chat_answers: mockCalls, live_ai_calls: LIVE_CHAT ? all.filter((s) => s.chat_status).length : 0,
  median_step_change_ms: [...all.map((s) => s.step_change_ms ?? 99999)].sort((a, b) => a - b)[Math.floor(all.length / 2)],
  steps_under_1s: all.filter((s) => s.step_change_ms !== null && s.step_change_ms < 1000).length,
};
fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync('tests/results/tour-test.json', JSON.stringify(results, null, 2));
const md = ['# Guided tour test', '', `Run ${results.at} against ${BASE}. Welcome card shown: ${results.welcome.shown}; chooser opened: ${results.welcome.chooser}.`, '',
  `**${results.summary.passed} of ${results.summary.steps} steps pass**; analyst ${LIVE_CHAT ? 'live' : `mocked (${mockCalls} answers, 0 AI calls)`}; weekly loop after the head journey: ${JSON.stringify(results.journeys.find((j) => j.journey === 'head')?.loop ?? {})}; median step change ${results.summary.median_step_change_ms} ms; ${results.summary.steps_under_1s} steps under 1 s.`, '',
  '| Journey | Step | Title | Result | Step change | Chat | Failed checks |', '|---|---|---|---|---|---|---|',
  ...results.journeys.flatMap((j) => j.steps.map((s) => `| ${j.journey} | ${s.step} | ${s.title} | ${s.pass ? 'pass' : 'FAIL'} | ${s.step_change_ms ?? '–'} ms | ${s.chat_status ?? '–'} | ${s.checks.filter((c) => c.pass === false).map((c) => c.label.replace(/\|/g, '/')).join('<br>')} |`))].join('\n');
fs.writeFileSync('tests/results/tour-test.md', md);
console.log('\n' + JSON.stringify(results.summary));
process.exit(0);
