// Load test: reset the demo data, then load every page N times (default 10) and count timeouts and errors.
// Usage: node scripts/loadtest.mjs https://sponsorship-growth-center.vercel.app [--n 10]
// Writes tests/results/loadtest.json. Manual only.
import fs from 'node:fs';
const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const N = process.argv.includes('--n') ? Number(process.argv[process.argv.indexOf('--n') + 1]) : 10;
const PAGES = ['/', '/plan', '/pipeline', '/deadlines', '/tasks', '/initiatives', '/campaigns', '/owners', '/brief', '/payments', '/budgets', '/replay',
  '/changes', '/data', '/results', '/renewals', '/report', '/deliverables', '/log', '/about'];
await fetch(`${BASE}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reset_demo', args: { confirm: 'RESET' } }) });
const out = []; let timeouts = 0; let errors = 0;
for (const p of PAGES) {
  const times = []; let bad = 0; let to = 0;
  for (let i = 0; i < N; i++) {
    const t = Date.now();
    try {
      const res = await fetch(`${BASE}${p}?asof=2025-03-15`, { signal: AbortSignal.timeout(60000) });
      const html = (await res.text()).replace(/<!-- -->/g, '');
      if (/statement timeout|canceling statement|taking longer than usual/i.test(html)) to++;
      else if (res.status !== 200 || /Could not load data|Application error|Internal Server Error/.test(html)) bad++;
    } catch { to++; }
    times.push(Date.now() - t);
  }
  times.sort((a, b) => a - b);
  timeouts += to; errors += bad;
  out.push({ page: p, loads: N, timeouts: to, errors: bad, median_ms: times[Math.floor(N / 2)], max_ms: times[N - 1] });
  console.log(`${p.padEnd(14)} ${N} loads  timeouts ${to}  errors ${bad}  median ${times[Math.floor(N / 2)]} ms  max ${times[N - 1]} ms`);
}
const summary = { base: BASE, at: new Date().toISOString(), loads: PAGES.length * N, timeouts, errors };
console.log(JSON.stringify(summary));
fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync('tests/results/loadtest.json', JSON.stringify({ summary, pages: out }, null, 2));
