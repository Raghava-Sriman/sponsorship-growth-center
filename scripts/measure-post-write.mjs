// Post-write speed on production: for several kinds of write, time the write and the first page loads right after it, then the warm loads.
// Usage: node scripts/measure-post-write.mjs https://sponsorship-growth-center.vercel.app [rounds]. Changes demo data (reset it afterwards).
// Writes tests/results/post-write-timings.json.
import fs from 'node:fs';
const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const ROUNDS = Number(process.argv.find((a) => /^\d+$/.test(a)) || 3);
const AS = '2025-03-15'; const EOD = `${AS}T23:59:00+05:30`;
const PAGES = ['/', '/pipeline', '/tasks', '/payments', '/campaigns'];
const t = async (url, init) => { const t0 = Date.now(); try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(90000) }); const ttfb = Date.now() - t0; await r.text(); return { ms: Date.now() - t0, ttfb, status: r.status }; } catch (e) { return { ms: Date.now() - t0, status: 0, error: String(e.cause?.code ?? e.message) }; } };
const page = (p) => t(`${BASE}${p}${p.includes('?') ? '&' : '?'}asof=${AS}`);
const post = async (action, args) => { const t0 = Date.now(); try { const r = await fetch(`${BASE}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, args, asOf: AS }), signal: AbortSignal.timeout(90000) }); const j = await r.json(); return { ms: Date.now() - t0, ok: !!j.ok, error: j.error }; } catch (e) { return { ms: Date.now() - t0, ok: false, error: String(e.cause?.code ?? e.message) }; } };
const invoice = async () => { for (let i = 0; i < 4; i++) { try { return (await (await fetch(`${BASE}/api/tour?asof=${AS}`)).json()).invoice; } catch { await new Promise((r) => setTimeout(r, 1500)); } } };
for (const p of PAGES) { await page(p); await page(p); }       // warm
const out = [];
const kinds = {
  'task created': (i) => post('create_tasks', { tasks: [{ title: `timing probe ${i}`, owner_id: 'T03', due_date: '2025-03-20' }], created_by: 'user', draft_key: `timing-${Date.now()}-${i}` }),
  'payment partial': async (i) => { const inv = await invoice(); return post('update_payment', { id: inv.id, patch: { received_amount_inr: 5000 + i, received_at: `${AS}T12:00:00+05:30`, note: 'timing probe' } }); },
  'setting saved': (i) => post('update_setting', { key: 'pay_on_time_prob', value: 1 }),
  'stage / value change': (i) => post('change_stage', { opportunity_id: ['O048', 'O053', 'O058', 'O038'][i % 4], stage: i % 2 ? 'proposal_sent' : 'negotiating', proposed_value_inr: 90000 + i * 1000, effective_at: EOD }),
};
for (const [kind, run] of Object.entries(kinds)) {
  for (let i = 0; i < ROUNDS; i++) {
    const w = await run(i);
    const first = {}; const ttfb = {};
    for (const p of PAGES) { const r = await page(p); first[p] = r.ms; ttfb[p] = r.ttfb; if (r.error || r.status !== 200) first[p + ' ERR'] = r.error ?? r.status; }           // the user's refresh right after the write
    const warm = {};
    for (const p of PAGES) warm[p] = (await page(p)).ms;
    out.push({ kind, round: i + 1, write_ms: w.ms, write_ok: w.ok, write_error: w.error, first, ttfb, warm });
    console.log(kind, i + 1, `write ${w.ms} ms`, 'first', JSON.stringify(first), 'warm', JSON.stringify(warm));
  }
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const summary = Object.fromEntries(Object.keys(kinds).map((k) => { const rows = out.filter((r) => r.kind === k); return [k, { write_median_ms: med(rows.map((r) => r.write_ms)), first_load_median_ms: Object.fromEntries(PAGES.map((p) => [p, med(rows.map((r) => r.first[p]))])), first_load_ttfb_max_ms: Math.max(...rows.flatMap((r) => PAGES.map((p) => r.ttfb[p] ?? 0))), first_load_max_ms: Math.max(...rows.flatMap((r) => PAGES.map((p) => r.first[p]))), warm_max_ms: Math.max(...rows.flatMap((r) => PAGES.map((p) => r.warm[p]))) }]; }));
console.log(JSON.stringify(summary, null, 1));
fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync('tests/results/post-write-timings.json', JSON.stringify({ base: BASE, at: new Date().toISOString(), rounds: ROUNDS, summary, runs: out }, null, 2));
