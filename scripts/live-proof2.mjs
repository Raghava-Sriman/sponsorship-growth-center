// The single live AI question of the finish run: the post-edit question that failed on 28 Nov ("I changed a deal's value, what is the forecast now?").
// Usage: node scripts/live-proof2.mjs https://sponsorship-growth-center.vercel.app   (one live call; never run twice). Resets nothing: run npm run reset after.
// The edit goes through the UI write path with the as-of date, exactly as the app sends it. Writes tests/results/live-proof-2.json.
import fs from 'node:fs';
const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const AS = '2025-03-15';
const post = async (action, args) => (await fetch(`${BASE}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, args, asOf: AS }) })).json();
const edit = await post('change_stage', { opportunity_id: 'O048', stage: 'negotiating', proposed_value_inr: 180000, effective_at: `${AS}T23:59:00+05:30` });
console.log('edit', JSON.stringify(edit).slice(0, 120));
await new Promise((r) => setTimeout(r, 10000));            // the before/after snapshot is written in the background after the edit
const q = 'I changed the value of Evergreen Pantry (O048) from 90,000 to 1,80,000. What is the forecast cash before the fest now?';
const res = await (await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'sgc_sid=live-proof-finish-1' }, body: JSON.stringify({ message: q, contents: [], asOf: AS }) })).json();
const rec = { at: new Date().toISOString(), base: BASE, as_of: AS, question: q, edit_ok: !!edit.ok, status: res.status ?? null, provider: res.provider ?? null, model: res.model ?? null,
  tools: (res.toolCalls ?? []).map((t) => ({ name: t.name, args: t.args })), refused: /can.?t answer|cannot answer|data can.?t/i.test(res.reply ?? ''), reply: res.reply };
console.log(rec.status, rec.provider, rec.model, rec.tools.map((t) => t.name).join(','), 'refused:', rec.refused);
console.log((res.reply ?? '').slice(0, 600));
fs.writeFileSync('tests/results/live-proof-2.json', JSON.stringify(rec, null, 2));
