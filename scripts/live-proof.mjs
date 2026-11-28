// The three live AI questions allowed for the final build (one call each): Q1, Q5 and Q9 of the evaluation questions.
// Usage: node scripts/live-proof.mjs https://sponsorship-growth-center.vercel.app
// Q9 edits one deal first through the UI write path (value Rs 90,000 -> Rs 1,80,000 on O048) and the demo data is reset afterwards.
// Writes tests/results/live-proof.json (provider, model, reply, tools, as recorded). Never run twice: it spends live quota.
import fs from 'node:fs';
const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const AS = '2025-03-15';
const headers = { 'content-type': 'application/json', cookie: 'sgc_sid=live-proof-final-1' };
const ask = async (message) => {
  const r = await fetch(`${BASE}/api/chat`, { method: 'POST', headers, body: JSON.stringify({ message, contents: [], asOf: AS }) });
  return r.json();
};
const record = [];
const keep = (id, q, res, extra = {}) => { record.push({ id, q, as_of: AS, at: new Date().toISOString(), status: res.status ?? null, provider: res.provider ?? null, model: res.model ?? null, cached: !!res.cached, tools: (res.toolCalls ?? []).map((t) => t.name), reply: res.reply, ...extra }); console.log(id, res.status, res.provider, res.model, (res.reply ?? '').slice(0, 160).replace(/\n/g, ' ')); };

keep('Q1', 'Did any cold deal remain confirmed on 15 Mar 2025?', await ask('Did any cold deal remain confirmed on 15 Mar 2025?'));
keep('Q5', 'What if warm conversion drops to 60%?', await ask('What if warm conversion drops to 60%?'));

const forecast = async () => (await (await fetch(`${BASE}/api/tour?asof=${AS}`)).json());
const before = (await forecast()).forecast ?? null;
const w = await fetch(`${BASE}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'change_stage', args: { opportunity_id: 'O048', stage: 'negotiating', proposed_value_inr: 180000 }, asOf: AS }) });
const wj = await w.json();
console.log('edit O048 value', w.status, wj.error ?? 'ok');
const after = (await forecast()).forecast ?? null;
keep('Q9', 'I changed the value of Evergreen Pantry (O048) from 90,000 to 1,80,000. What is the forecast now?', await ask('I changed the value of Evergreen Pantry (O048) from 90,000 to 1,80,000. What is the forecast cash before the fest now?'), { edit: { status: w.status, error: wj.error ?? null }, forecast_before: before, forecast_after: after });

fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync('tests/results/live-proof.json', JSON.stringify({ at: new Date().toISOString(), base: BASE, live_calls: 3, results: record }, null, 2));
