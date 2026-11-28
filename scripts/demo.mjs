// Runs the demo workflow at 15 Mar 2025 against a running app and checks each step.
// Usage: node scripts/demo.mjs https://sponsorship-growth-center.vercel.app [--reset]
//   Detect -> Diagnose (owner load) -> Decide (rebalance) -> Execute (11 tasks after Confirm) -> Measure (7-day rule and forecast),
//   then: move a deal, cash in hand, a question the data cannot answer, plan v5 and deadlines pages.
// Steps that write use the same /api/actions endpoint as the UI's Confirm and Save buttons.
// --reset restores the seeded state afterwards (calls the in-app reset, which needs confirmation text).
const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const RESET = process.argv.includes('--reset');
const AS_OF = '2025-03-15';
const OPP = 'O032'; // Cedar Learning festival partnership: proposal_sent, ₹55,000 cash, last change 9 Mar
let contents = [];
const log = (s = '') => console.log(s);
const ok = (cond, msg) => { log(`  ${cond ? '✔' : '✖'} ${msg}`); if (!cond) process.exitCode = 1; };

async function req(path, body, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(`${BASE}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(300000) } : { signal: AbortSignal.timeout(300000) });
      return res;
    } catch (e) {
      if (i >= tries) throw e;
      log(`  (network error: ${e.cause?.code ?? e.message}; retrying)`);
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}
async function ask(message) {
  const j = await (await req('/api/chat', { message, contents, asOf: AS_OF })).json();
  if (j.error) throw new Error(j.error);
  if (j.status !== 'ok') { log(`\nQ: ${message}\n${j.reply}`); throw new Error(`chat status ${j.status}`); }
  contents = j.contents;
  log(`\nQ: ${message}\n[${j.model}; tools: ${j.toolCalls.map((t) => t.name).join(', ')}]\n${j.reply}\n`);
  return j;
}
async function action(name, args) {
  const j = await (await req('/api/actions', { action: name, args, asOf: AS_OF })).json();
  if (j.error) throw new Error(j.error);
  return j.rows;
}
const page = async (path) => (await (await req(path)).text()).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const taskCount = async () => (await (await req('/api/tasks')).json()).count;
async function measure() {
  const home = await page(`/?asof=${AS_OF}`);
  const ini = await page(`/initiatives?asof=${AS_OF}`);
  return {
    confirmed: Number((home.match(/Confirmed partnerships vs target (\d+)/) || [])[1]),
    projected: Number((home.match(/([\d.]+) projected deals vs \d+ target/) || [])[1]),
    coverage: (home.match(/coverage (\d+%)/) || [])[1],
    idleWarm: Number((home.match(/qualified brands have no opportunity \((\d+) warm\)/) || [])[1]),
    sevenDay: (ini.match(/(\d+ of \d+ \(\d+%\)); median/) || [])[1],
  };
}

log(`Demo at ${AS_OF} against ${BASE}`);
const m0 = await measure();
log(`Start: ${m0.confirmed} confirmed, ${m0.projected} projected deals (coverage ${m0.coverage}), ${m0.idleWarm} idle warm brands, 7-day rule ${m0.sevenDay}`);

log('\n=== 1. Detect: why are we behind on partnerships?');
const s1 = await ask('Why are we behind on partnerships?');
ok(/\b17\b/.test(s1.reply) && /\b28\b/.test(s1.reply), '17 vs 28 on the revised plan');
ok(/\b11\b/.test(s1.reply), '11 idle warm qualified brands');
ok(/cold/i.test(s1.reply), 'cold campaigns named');

log('=== 2. Diagnose: owner load');
const s2 = await ask('Which owners should take those brands?');
ok(/Kabir/.test(s2.reply) && /(126|0 open|no open|zero open)/i.test(s2.reply + JSON.stringify(s2.toolCalls)), 'Brands stall at the handoff: Kabir owns 126 of 180 brands and no opportunities.');
log('  ' + 'Brands stall at the handoff: Kabir owns 126 of 180 brands and no opportunities.');

log('=== 3. Decide: rebalance (7-day rule: lowest load, account owners only)');
const plan = await (await req(`/api/rebalance?asof=${AS_OF}`)).json();
const per = plan.rows.reduce((m, r) => ({ ...m, [r.suggested_owner_name]: (m[r.suggested_owner_name] ?? 0) + 1 }), {});
ok(plan.rows.length === 11, `rebalance plan for ${plan.rows.length} idle warm brands: ${JSON.stringify(per)}`);
ok(per['Meera Iyer'] === 6 && per['Nisha Rao'] === 3 && per['Riya Kapoor'] === 2 && !per['Kabir Shah'], 'only account owners get brands: Meera 6, Nisha 3, Riya 2, Kabir 0');

log('=== 4. Execute: bot drafts 11 tasks -> user confirms -> tasks appear');
const s4 = await ask('Create tasks for them');
let drafts = s4.drafts.flatMap((d) => d.tasks);
ok(drafts.length === 11, `draft returned with ${drafts.length} tasks (nothing saved yet)`);
if (drafts.length !== 11) {
  log('  (using the Pipeline page rebalance draft instead)');
  drafts = plan.rows.map((r) => ({ title: `Send proposal to ${r.brand_name}`, owner_id: r.suggested_owner_id, related_brand_id: r.brand_id, initiative_id: 'B2', due_date: '2025-03-18' }));
}
const before = await taskCount();
await action('create_tasks', { tasks: drafts, created_by: 'chatbot' });
const after = await taskCount();
ok(after - before === 11, `Confirm wrote ${after - before} tasks; Tasks page now lists ${after}`);
contents.push({ role: 'user', parts: [{ text: `[App note: the user confirmed the draft; ${after - before} tasks were saved]` }] });
contents.push({ role: 'model', parts: [{ text: 'Noted: the drafted tasks are now saved on the Tasks page.' }] });

const mTasks = await measure();
ok(mTasks.projected === m0.projected && mTasks.coverage === m0.coverage, `creating the 11 tasks did not move the forecast (${m0.projected} projected, coverage ${m0.coverage}): tasks never change it`);
ok(mTasks.idleWarm === 11, 'idle warm brands are still 11 after the tasks (a task is not a proposal)');

log('\n=== 5. Measure: owners send the proposals -> idle brands and the 7-day rate move');
for (const r of plan.rows) await action('open_opportunity', { brand_id: r.brand_id, owner_id: r.suggested_owner_id, stage: 'proposal_sent', effective_at: `${AS_OF}T23:59:00+05:30` });
const m1 = await measure();
log(`After: ${m1.projected} projected deals (coverage ${m1.coverage}), ${m1.idleWarm} idle warm brands, 7-day rule ${m1.sevenDay}`);
ok(m1.idleWarm === 0 && m0.idleWarm === 11, `idle warm brands ${m0.idleWarm} -> ${m1.idleWarm}`);
ok(Math.abs(m1.projected - m0.projected - 5.5) < 0.15, `forecast ${m0.projected} -> ${m1.projected}: the 11 new opportunities count at the Plan page new-opportunity close rate (11 x 0.50 [A] = +5.5)`);
log('  (opportunity creation and stage changes are the only things that move the forecast; tasks never do)');
ok(!!m1.sevenDay, `7-day rule now ${m1.sevenDay} (late proposals do not count as within 7 days)`);

log('\n=== 6. Move one opportunity to partner_confirmed -> overview updates');
const [row] = await action('change_stage', { opportunity_id: OPP, stage: 'partner_confirmed', effective_at: `${AS_OF}T23:59:00+05:30` });
const m2 = await measure();
ok(m2.confirmed === m0.confirmed + 1, `Overview confirmed partnerships ${m0.confirmed} -> ${m2.confirmed} (new history row ${row.history_id}; dataset rows untouched)`);
const s6 = await ask('How many partnerships are confirmed now, against the target?');
ok(s6.reply.includes(String(m2.confirmed)) && s6.reply.includes('28'), `the analyst now answers ${m2.confirmed} of 28 (it read the edited data)`);

log('\n=== 7. How much of that is cash in hand?');
const s7 = await ask('How much of that is cash in hand?');
ok(/simulat|\[S\]/i.test(s7.reply), 'flags payments as simulated');
ok(/(3\.2|3,15,000|3\.15)/.test(s7.reply), 'quotes cash received by 15 Mar (₹3,15,000)');

log('=== 8. Which sponsor has the biggest marketing budget?');
const s8 = await ask('Which sponsor has the biggest marketing budget?');
ok(/(can't|cannot|can not|does not|doesn't|do not|don't|no field|not (available|in the data|recorded|tracked))/i.test(s8.reply), 'says the data cannot answer and why');

log('\n=== 9. Plan v5, deadlines, data checks (pages)');
const pl0 = await page('/plan');
ok(/₹6\.2L/.test(pl0) && /₹16\.4L/.test(pl0) && /₹28\.3L/.test(pl0) && /₹31\.9L/.test(pl0), 'Plan v5: Low ₹6.2L, Base ₹16.4L, Stretch ₹28.3L, ceiling ₹31.9L');
const pl = await page('/plan?weeks=8');
ok(/818 h/.test(pl) && /over capacity/.test(pl), 'Plan: 818 h, over capacity at 8 weeks');
const dl = await page(`/deadlines?asof=${AS_OF}`);
ok(/T-35 sign-by/.test(dl) && Number((dl.match(/Alerts \((\d+)\)/) || [])[1]) >= 29, 'Deadlines: T-35 marker; every open deal past T-30 is red');
const dcEdited = (await page('/data')).match(/(\d+) of (\d+) pass/);
log(`  Data checks with the demo edits in place: ${dcEdited ? dcEdited[0] : '?'} (edits at 15 Mar move the hand-verified values, as intended)`);

if (RESET) {
  log('\nResetting app data to the seeded state…');
  await action('reset_demo', { confirm: 'RESET' });
  const m3 = await measure();
  log(`  after reset: ${m3.confirmed} confirmed, ${m3.idleWarm} idle warm brands, ${await taskCount()} tasks`);
  const dcm = (await page('/data')).match(/(\d+) of (\d+) pass/);
  ok(dcm && dcm[1] === dcm[2], `Data checks after reset: ${dcm ? dcm[0] : 'not found'}`);
}
log(process.exitCode ? '\nDemo finished with failures.' : '\nDemo finished: all steps passed.');
