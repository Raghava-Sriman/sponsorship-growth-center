// Edit test (consistency pass item 8): an answer must follow an edit. Spends at most ONE live AI question.
//   Q1 (clean data) comes from the stored answers: no AI call. Then O032 -> partner_confirmed on 15 Mar.
//   Q2 (same question, new data version) goes to the live analyst once and must say 18. Reloading the home page shows 18 of 28,
//   and asking again is a cache hit (no AI). The demo data is reset at the end.
// Usage: node scripts/edit-test.mjs https://sponsorship-growth-center.vercel.app   (writes tests/results/edit-test.json). Manual only.
import fs from 'node:fs';
const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const AS = '2025-03-15'; const Q = 'How many partnerships are confirmed against the target?';
const post = async (path, body) => (await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const ask = (message) => post('/api/chat', { message, contents: [], asOf: AS });
const steps = []; let liveCalls = 0;
const step = (name, ok, detail) => { steps.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${JSON.stringify(detail).slice(0, 220)}`); };
const home = async () => (await (await fetch(`${BASE}/?asof=${AS}`)).text()).replace(/<!-- -->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
try {
  await post('/api/actions', { action: 'reset_demo', args: { confirm: 'RESET' } });
  const r1 = await ask(Q);
  step('Q1 from stored answers (no AI): 17 of 28', r1.cached === true && /\b17\b/.test(r1.reply) && /\b28\b/.test(r1.reply), { cached: r1.cached, reply: r1.reply?.slice(0, 160) });
  const w = await post('/api/actions', { action: 'change_stage', args: { opportunity_id: 'O032', stage: 'partner_confirmed', effective_at: `${AS}T23:59:00+05:30` } });
  step('confirm O032', !w.error, w.error ?? 'ok');
  const r2 = await ask(Q);
  if (!r2.cached && r2.provider) liveCalls++;
  step('Q2 after the edit (live analyst): 18', r2.status === 'ok' && !r2.cached && /\b18\b/.test(r2.reply), { status: r2.status, provider: r2.provider, model: r2.model, cached: r2.cached, reply: r2.reply?.slice(0, 200) });
  const h = await home();
  step('reload: home page shows 18 confirmed', /\b18\b[^<]{0,40}(of|\/)\s*28/.test(h) || /18 of 28/.test(h), { found18of28: /18 of 28/.test(h) });
  const r3 = await ask(Q);
  step('ask again: cache hit, same answer, no AI', r3.cached === true && r3.reply === r2.reply, { cached: r3.cached });
} catch (e) {
  step('run', false, String(e));
} finally {
  const r = await post('/api/actions', { action: 'reset_demo', args: { confirm: 'RESET' } });
  step('reset demo data', !r.error, r.error ?? 'ok');
}
fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync('tests/results/edit-test.json', JSON.stringify({ base: BASE, at: new Date().toISOString(), live_ai_questions: liveCalls, steps }, null, 2));
console.log(`live AI questions: ${liveCalls}; ${steps.filter((s) => s.ok).length}/${steps.length} passed`);
