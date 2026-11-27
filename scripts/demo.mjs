// Runs the demo workflow at 15 Mar 2025 against a running app and checks each step.
// Usage: node scripts/demo.mjs https://sponsorship-growth-center.vercel.app [--reset]
// Steps 3 and 4 use the same /api/actions endpoint as the UI's Confirm and Save buttons.
// --reset restores the seeded state afterwards (needs Supabase keys in .env.local).
import { spawnSync } from 'node:child_process';

const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const RESET = process.argv.includes('--reset');
const AS_OF = '2025-03-15';
const OPP = 'O032'; // Cedar Learning festival partnership: proposal_sent, ₹55,000 cash, last change 9 Mar (editable on 15 Mar)
let contents = [];
const log = (s = '') => console.log(s);
const ok = (cond, msg) => { log(`  ${cond ? '✔' : '✖'} ${msg}`); if (!cond) process.exitCode = 1; };

async function ask(message) {
  const res = await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, contents, asOf: AS_OF }) });
  const j = await res.json();
  if (!res.ok || j.error) throw new Error(j.error || res.status);
  if (j.status !== 'ok') { log(`\nQ: ${message}\n${j.reply}`); throw new Error(`chat status ${j.status}`); }
  contents = j.contents;
  log(`\nQ: ${message}\n[${j.model}; tools: ${j.toolCalls.map((t) => t.name).join(', ')}]\n${j.reply}\n`);
  return j;
}
async function action(name, args) {
  const res = await fetch(`${BASE}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: name, args, asOf: AS_OF }) });
  const j = await res.json();
  if (!res.ok || j.error) throw new Error(j.error || res.status);
  return j.rows;
}
const taskCount = async () => (await (await fetch(`${BASE}/api/tasks`)).json()).count;
const overviewConfirmed = async () => {
  const html = await (await fetch(`${BASE}/?asof=${AS_OF}`)).text();
  const m = html.replace(/<!-- -->/g, '').match(/Confirmed partnerships vs target<\/div><div[^>]*>(\d+)/);
  return m ? Number(m[1]) : NaN;
};

log(`Demo at ${AS_OF} against ${BASE}`);
log('\n=== 1. Why are we behind on partnerships?');
const s1 = await ask('Why are we behind on partnerships?');
ok(/\b17\b/.test(s1.reply) && /\b28\b/.test(s1.reply), '17 vs 28 on the revised plan');
ok(/cold/i.test(s1.reply) && /\b0\b|zero|none/i.test(s1.reply), 'cold campaigns: 0 confirmed');
ok(/\b11\b/.test(s1.reply), '11 idle warm qualified brands');

log('=== 2. What should we do this week?');
const s2 = await ask('What should we do this week?');
ok(/(opportunit|proposal)/i.test(s2.reply) && /(Kabir|Nisha|Riya|Meera)/.test(s2.reply), 'proposals/opportunities for idle brands, with owners');

log('=== 3. Bot drafts tasks -> user confirms -> tasks appear');
let drafts = s2.drafts;
if (!drafts.length) drafts = (await ask('Draft those as tasks for the owners.')).drafts;
ok(drafts.length > 0, `draft returned (${drafts.flatMap((d) => d.tasks).length} tasks, nothing saved yet)`);
const before = await taskCount();
await action('create_tasks', { tasks: drafts.flatMap((d) => d.tasks), created_by: 'chatbot' });
const after = await taskCount();
ok(after > before, `Confirm wrote ${after - before} tasks; Tasks page now lists ${after}`);
contents.push({ role: 'user', parts: [{ text: `[App note: the user confirmed the draft; ${after - before} tasks were saved]` }] });
contents.push({ role: 'model', parts: [{ text: 'Noted: the drafted tasks are now saved on the Tasks page.' }] });

log('\n=== 4. Move one opportunity to partner_confirmed -> overview updates');
const c0 = await overviewConfirmed();
const [row] = await action('change_stage', { opportunity_id: OPP, stage: 'partner_confirmed', effective_at: `${AS_OF}T23:59:00+05:30` });
const c1 = await overviewConfirmed();
ok(c1 === c0 + 1, `Overview confirmed partnerships ${c0} -> ${c1} (new history row ${row.history_id}; dataset rows untouched)`);

log('\n=== 5. How much of that is cash in hand?');
const s5 = await ask('How much of that is cash in hand?');
ok(/simulat/i.test(s5.reply), 'flags payments as simulated');
ok(/(3\.2|3,15,000|3\.15)/.test(s5.reply), 'quotes cash received by 15 Mar (₹3,15,000)');

log('=== 6. Which sponsor has the biggest marketing budget?');
const s6 = await ask('Which sponsor has the biggest marketing budget?');
ok(/(can't|cannot|can not|does not|doesn't|do not|don't|no field|not (available|in the data|recorded|tracked))/i.test(s6.reply), 'says the data cannot answer and why');

log('\n=== 7. Deadlines, plan v4 and audience (pages)');
const page = async (path) => (await (await fetch(`${BASE}${path}`)).text()).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const dl = await page(`/deadlines?asof=${AS_OF}`);
const alerts = Number((dl.match(/Alerts \((\d+)\)/) || [])[1]);
ok(alerts >= 29, `Deadlines: ${alerts} red alerts at 15 Mar (every open deal is past T-30; O032 is now confirmed)`);
const plan = await page('/plan?weeks=8');
ok(/818 h/.test(plan) && /over capacity/.test(plan), 'Plan v4: 818 h plan, over capacity at 8 weeks');
const home = await page(`/?asof=2025-04-20`);
ok(/2,050/.test(home) && /2,200/.test(home), 'Audience card at 20 Apr: 2,050 unique visitors vs 2,200 target');

log('\n=== 8. Copilot: draft outreach');
const s8 = await ask('Draft an outreach email and proposal outline for Cedar Learning');
ok(s8.toolCalls.some((t) => t.name === 'draft_outreach') && /\[A\]/.test(s8.reply), 'email + outline drafted from the brand data, guesses tagged [A]');
ok(/(nothing (has been|was) sent|not (been )?sent|draft only)/i.test(s8.reply), 'says nothing was sent');

if (RESET) {
  log('\nResetting app data to the seeded state…');
  spawnSync(process.execPath, ['scripts/reset-app-data.mjs'], { stdio: 'inherit' });
}
log(process.exitCode ? '\nDemo finished with failures.' : '\nDemo finished: all steps passed.');
