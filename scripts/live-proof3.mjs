// The single live AI call of the Gemini key 2 task: one question forced onto key 2 (provider "gemini2"), to confirm generation works on its own quota.
// Usage: node scripts/live-proof3.mjs https://sponsorship-growth-center.vercel.app   (one live call; never run twice). Changes no data.
// Writes tests/results/live-proof-3.json. The key itself is never read here; the server holds it.
import fs from 'node:fs';
const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const AS = '2025-03-15';
const q = 'Which campaign has confirmed the most value so far, and how much?';
const res = await (await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'sgc_sid=live-proof-key2-1' }, body: JSON.stringify({ message: q, contents: [], asOf: AS, provider: 'gemini2' }) })).json();
const rec = { at: new Date().toISOString(), base: BASE, as_of: AS, question: q, forced_provider: 'gemini2', status: res.status ?? null, provider: res.provider ?? null, model: res.model ?? null,
  tools: (res.toolCalls ?? []).map((t) => ({ name: t.name, args: t.args })), reply: res.reply };
console.log(rec.status, rec.provider, rec.model, rec.tools.map((t) => t.name).join(','));
console.log((res.reply ?? '').slice(0, 500));
fs.writeFileSync('tests/results/live-proof-3.json', JSON.stringify(rec, null, 2));
