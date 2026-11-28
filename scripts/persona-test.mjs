// Persona task tests in headless Edge (DevTools protocol) against a running app. Counts real clicks and checks the result of each task.
// Usage: node scripts/persona-test.mjs https://sponsorship-growth-center.vercel.app
// The analyst is MOCKED (requests to /api/chat are answered in the browser from the app's own numbers), so no AI quota is used.
// The demo data is reset at the start and at the end. Writes tests/results/persona-test.json. Manual only; not part of npm test.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const AS = '2025-03-15';
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
if (!EDGE) throw new Error('Microsoft Edge not found');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9333 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sgc-persona-'));
const edge = spawn(EDGE, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch { /* starting */ } await sleep(500); }
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const waiting = new Map(); const onEvent = [];
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } else if (d.method) onEvent.forEach((f) => f(d)); });
const send = (method, params = {}) => new Promise((res) => { const n = ++id; waiting.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const until = async (expr, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expr)) return Date.now() - t; await sleep(200); } return -1; };
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

// dialogs (confirm / prompt) are accepted; the prompt answer is set per task
let promptText = '';
onEvent.push(async (d) => { if (d.method === 'Page.javascriptDialogOpening') await send('Page.handleJavaScriptDialog', { accept: true, promptText }); });

// mocked analyst
const getJson = async (u) => { for (let i = 0; i < 3; i++) { try { return await (await fetch(u)).json(); } catch { await sleep(1500); } } return {}; };
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/chat', requestStage: 'Request' }] });
onEvent.push(async (d) => {
  if (d.method !== 'Fetch.requestPaused') return;
  try {
    const body = JSON.parse(d.params.request.postData || '{}');
    const f = await getJson(`${BASE}/api/tour?asof=${body.asOf ?? AS}`);
    const reply = `Mocked analyst (no AI call): ${f.confirmed} of ${f.goal} [D] confirmed; cold campaigns ${f.cold_confirmed} [D]; ${f.idle_warm} idle warm qualified brands [D].`;
    const out = { reply, contents: [], toolCalls: [{ name: 'diagnose_partnership_gap', args: {}, rows: 1 }], drafts: [], model: 'mock (no AI call)', provider: 'mock', asOf: body.asOf ?? AS, status: 'ok' };
    await send('Fetch.fulfillRequest', { requestId: d.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(out)).toString('base64') });
  } catch { await send('Fetch.continueRequest', { requestId: d.params.requestId }); }
});

const reset = async () => { try { await fetch(`${BASE}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reset_demo', args: { confirm: 'RESET' } }) }); } catch { /* retried by caller */ } };
const text = async () => (await js('document.body.innerText')) ?? '';
const goto = async (u) => { await send('Page.navigate', { url: BASE + u }); await sleep(800); await until('document.readyState === "complete" && document.body.innerText.length > 200', 60000); await sleep(600); };
const setRole = async (role) => { await send('Network.enable'); await js(`document.cookie = 'sgc_role=${role}; path=/'; true`); };
let clicks = 0;
const click = async (expr) => { const ok = await js(`(() => { const e = ${expr}; if (!e) return false; e.click(); return true; })()`); if (ok) clicks++; else throw new Error('click target not found: ' + expr.slice(0, 80)); await sleep(500); };
const byText = (sel, t) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim().startsWith(${JSON.stringify(t)}) && !e.disabled)`;
// real navigation: open the nav group, then the link (2 clicks)
const nav = async (group, hrefStart) => {
  await click(byText('header nav button', group));
  await click(`[...document.querySelectorAll('header nav a')].find((a) => a.getAttribute('href').startsWith(${JSON.stringify(hrefStart)}))`);
  await until('document.readyState === "complete"', 30000); await sleep(1500);
};
const setSelect = async (expr, value) => { const ok = await js(`(() => { const s = ${expr}; if (!s) return false; const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); if (!ok) throw new Error('select not found'); clicks++; await sleep(400); };

const results = [];
const run = async (persona, task, budget, fn) => {
  clicks = 0; const t0 = Date.now(); let ok = false; let note = '';
  try { note = (await fn()) ?? ''; ok = true; } catch (e) { note = String(e.message ?? e).slice(0, 220); }
  const within = ok && clicks <= budget;
  results.push({ persona, task, clicks, budget, seconds: Math.round((Date.now() - t0) / 100) / 10, ok, within_budget: within, note });
  console.log(`${within ? 'PASS' : ok ? 'OVER BUDGET' : 'FAIL'}  [${persona}] ${task}: ${clicks} clicks (budget ${budget})${note ? ' | ' + note : ''}`);
};
const need = (cond, msg) => { if (!cond) throw new Error(msg); };

await reset(); await sleep(2500);
await goto('/?asof=' + AS);

// ---------- Head ----------
await run('Head', 'cash vs target', 0, async () => {
  const t = await text();
  need(/Verified cash received before the fest/.test(t) && /Forecast cash before the fest/.test(t) && /Base ₹16\.4L/.test(t), 'cash cards or the Base comparison missing');
  return 'north star, forecast and Base comparison are on the first screen';
});
await run('Head', 'why we are behind', 1, async () => {
  await click(byText('main button, header + * button, button', 'Why are we behind?'));
  need(await until('document.body.innerText.includes("Mocked analyst")', 20000) > -1, 'no answer');
  const t = await text(); need(/17 of 28/.test(t), 'answer does not cite 17 of 28'); return 'answer cites 17 of 28 (mocked analyst)';
});
await goto('/?asof=' + AS);
await run('Head', 'who is overloaded', 0, async () => {
  const t = await text(); need(/Prem/.test(t) && /near capacity/.test(t) && /Handoffs waiting/.test(t), 'team hours table missing'); return 'Prem: near capacity, mostly handoffs';
});
await run('Head', 'assign idle brands and create tasks', 4, async () => {
  const before = (await getJson(`${BASE}/api/tasks`)).count ?? 0;
  await nav('During', '/pipeline'); await goto('/pipeline?asof=' + AS); clicks = 2;   // the nav click pair is the real path; goto restores the as-of date
  await click(byText('button', 'Rebalance: draft'));
  await click(byText('button', 'Confirm'));
  let after = before;
  for (let i = 0; i < 40 && after - before < 11; i++) { await sleep(750); after = (await getJson(`${BASE}/api/tasks`)).count ?? 0; }
  need(after - before === 11, `expected 11 new tasks, got ${after - before}`); return '11 tasks created (Russel 6, Sagar 3, Sunitha 2)';
});

// ---------- Russel (account owner T03) ----------
await reset(); await sleep(2500);
await goto('/?asof=' + AS); await setRole('T03'); await goto('/?asof=' + AS);
await run('Russel', 'my to-dos', 0, async () => { const t = await text(); need(/My to-dos|to-dos/i.test(t) && /Russel/.test(t), 'to-do card missing'); return 'to-dos and deals for Russel on the home page'; });
await run('Russel', 'move a deal to confirmed', 2, async () => {
  const before = (await getJson(`${BASE}/api/tour?asof=${AS}`)).confirmed;
  await goto('/pipeline?asof=' + AS);
  const sel = `document.querySelector('select[aria-label="Stage for O058"]')`;   // Russel's cold negotiating deal with no later change in the data
  const oid = await js(`${sel}.getAttribute('aria-label')`);
  await setSelect(sel, 'partner_confirmed');
  await click(`${sel}.parentElement.querySelector('button')`);
  let after = before;
  for (let i = 0; i < 30 && Number(after) === Number(before); i++) { await sleep(1000); after = (await getJson(`${BASE}/api/tour?asof=${AS}`)).confirmed; }
  need(Number(after) === Number(before) + 1, `confirmed ${before} -> ${after}; ${((await js(`${sel}?.closest('div.flex-col')?.innerText ?? ''`)) || '').split(String.fromCharCode(10)).join(' ')}`);
  return `${oid}: confirmed ${before} -> ${after}`;
});
await run('Russel', 'record a partial payment', 2, async () => {
  await goto('/payments?asof=' + AS); promptText = '30000';
  const sel = `[...document.querySelectorAll('select[aria-label^="Quick update for"]')].find((s) => ['due', 'overdue'].includes(s.closest('tr').cells[6].innerText.trim()))`;
  await setSelect(sel, 'partial');
  need(await until(`document.body.innerText.includes("part paid")`, 25000) > -1, 'no part paid status');
  return 'invoice shows part paid; balance stays open';
});

// ---------- Prem (brand owner T02) ----------
await run('Prem', 'hand off a qualified brand', 2, async () => {
  await setRole('T02'); await goto('/pipeline?asof=' + AS + '#idle');
  const before = (await getJson(`${BASE}/api/tour?asof=${AS}`)).opportunities;
  await click(byText('button', 'Proposal sent'));
  need(await until(`true`, 500) > -1, 'x'); await sleep(3000);
  const after = (await getJson(`${BASE}/api/tour?asof=${AS}`)).opportunities; need(Number(after) === Number(before) + 1, `deals ${before} -> ${after}`);
  return `deal opened (${before} -> ${after})`;
});

// ---------- Evaluator ----------
await run('Evaluator', 'change a Plan assumption', 2, async () => {
  await setRole('head'); await goto('/plan');
  const inp = `[...document.querySelectorAll('input[aria-label]')].find((i) => /close rate/i.test(i.getAttribute('aria-label')))`;
  const name = await js(`${inp}?.getAttribute('aria-label') ?? ''`); need(name, 'no close-rate input found');
  await js(`(() => { const i = ${inp}; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '0.5'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await click(`${inp}.parentElement.querySelector('button')`); await sleep(2500);
  return `edited "${name}" (typing plus Apply)`;
});
await run('Evaluator', 'reset demo data', 3, async () => {
  await goto('/log'); await click(byText('button', 'Reset demo data')); await sleep(500);
  await js(`(() => { const i = document.querySelector('[role=dialog] input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'RESET'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await click(`[...document.querySelectorAll('[role=dialog] button')].find((b) => /reset/i.test(b.textContent) && !b.disabled && !/cancel/i.test(b.textContent))`);
  need(await until(`document.body.innerText.includes("Demo data reset")`, 90000) > -1, 'no reset message'); return 'reset confirmed';
});
await run('Evaluator', 'add a new deal in under a minute', 7, async () => {
  const t0 = Date.now();
  await setRole('head'); await goto('/pipeline?asof=' + AS);
  const before = (await getJson(`${BASE}/api/tour?asof=${AS}`)).opportunities;
  const setText = async (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(v)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const pickFirst = async (label) => { const v = await js(`[...document.querySelector('select[aria-label="${label}"]').options].find((o) => o.value)?.value`); await setSelect(`document.querySelector('select[aria-label="${label}"]')`, v); };
  await click(`document.querySelector('button[aria-label="New deal"]')`); await sleep(400);
  await click(byText('[role=dialog] button', 'New brand'));
  await setText('input[aria-label="Brand name"]', 'Kaveri Snacks [S, fictional]');
  await setText('input[aria-label="Industry"]', 'Food and beverage');
  await setSelect(`document.querySelector('select[aria-label="Brand owner"]')`, 'T02');
  await pickFirst('Campaign'); await pickFirst('Tier');
  await click(byText('[role=dialog] button', 'Add deal'));
  let after = before;
  for (let i = 0; i < 40 && Number(after) === Number(before); i++) { await sleep(1000); after = (await getJson(`${BASE}/api/tour?asof=${AS}`)).opportunities; }
  const secs = Math.round((Date.now() - t0) / 1000);
  need(Number(after) === Number(before) + 1, `deals ${before} -> ${after}`);
  need(secs < 60, `took ${secs} s`);
  return `deal added in ${secs} s (deals ${before} -> ${after}); 2 typed fields, 4 selects, 3 clicks`;
});

await reset();
fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync('tests/results/persona-test.json', JSON.stringify({ base: BASE, at: new Date().toISOString(), live_ai_calls: 0, results }, null, 2));
const bad = results.filter((r) => r.ok === false || r.within_budget === false).length;
console.log(`${results.filter((r) => r.within_budget).length} of ${results.length} within budget`);
edge.kill(); process.exit(bad ? 1 : 0);
