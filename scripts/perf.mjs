// Speed check: page load times (client side, full HTML) and per-RPC times (from inside the Vercel function, /api/perf).
// Usage: node scripts/perf.mjs https://sponsorship-growth-center.vercel.app [label]
// Writes tests/results/perf-<label>.json. Each page is loaded 3 times: the first is "cold" (may include a function cold start),
// the median of the next two is "warm".
import fs from 'node:fs';

const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const LABEL = process.argv.find((a, i) => i > 1 && !a.startsWith('http')) || 'run';
const PAGES = ['/', '/plan', '/pipeline', '/deadlines', '/tasks', '/initiatives', '/campaigns', '/owners', '/brief', '/payments', '/budgets', '/replay',
  '/changes', '/data', '/results', '/renewals', '/report', '/deliverables', '/log', '/about'];

async function time(url) {
  const t = Date.now();
  const res = await fetch(url, { signal: AbortSignal.timeout(90000), headers: { 'cache-control': 'no-cache' } });
  await res.text();
  return { ms: Date.now() - t, status: res.status };
}
const pages = [];
for (const p of PAGES) {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    try { runs.push(await time(`${BASE}${p}?asof=2025-03-15`)); } catch (e) { runs.push({ ms: 90000, status: 0 }); }
  }
  const warm = [runs[1].ms, runs[2].ms].sort((a, b) => a - b)[0];
  pages.push({ page: p, cold_ms: runs[0].ms, warm_ms: warm, status: runs.map((r) => r.status).join('/') });
  console.log(`${p.padEnd(14)} cold ${String(runs[0].ms).padStart(6)} ms   warm ${String(warm).padStart(6)} ms`);
}
let perf = null;
try {
  const res = await fetch(`${BASE}/api/perf`, { signal: AbortSignal.timeout(280000) });
  perf = await res.json();
  perf.server_timing = res.headers.get('server-timing')?.slice(0, 300);
  console.log(`\nFunction region ${perf.region}; DB round trip ${perf.db_ping_ms} ms; ${perf.rpcs.length} read RPCs in ${perf.total_ms} ms`);
  const slow = [...perf.rpcs].sort((a, b) => b.cold_ms - a.cold_ms).slice(0, 8);
  for (const r of slow) console.log(`  ${r.fn.padEnd(28)} cold ${String(r.cold_ms).padStart(5)} ms  cached ${String(r.cached_ms).padStart(4)} ms${r.error ? ' ERROR ' + r.error : ''}`);
} catch (e) { console.log('no /api/perf on this deployment:', e.message); }
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const summary = { base: BASE, label: LABEL, at: new Date().toISOString(), median_cold_ms: med(pages.map((p) => p.cold_ms)), median_warm_ms: med(pages.map((p) => p.warm_ms)),
  max_warm_ms: Math.max(...pages.map((p) => p.warm_ms)), pages_under_2s_warm: pages.filter((p) => p.warm_ms < 2000).length, pages: pages.length };
console.log('\n' + JSON.stringify(summary));
fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync(`tests/results/perf-${LABEL}.json`, JSON.stringify({ summary, pages, perf }, null, 2));
