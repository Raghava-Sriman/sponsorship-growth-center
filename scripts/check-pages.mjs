// Loads every page of a running app and fails on a non-200 response or on an error box ("Could not load data", "The database is behind the app").
// Usage: node scripts/check-pages.mjs https://sponsorship-growth-center.vercel.app
// Each page is loaded as the sponsorship head, as an owner (demo role cookie) and, where it matters, at a review-mode date.
const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const PAGES = ['/', '/dashboard', '/details', '/forecast', '/about', '/brief', '/budgets', '/campaigns', '/changes', '/data', '/deadlines', '/deliverables', '/initiatives', '/log',
  '/owners', '/payments', '/pipeline', '/plan', '/renewals', '/replay', '/report', '/results', '/tasks', '/populations', '/proof'];
const VARIANTS = [
  { label: 'head', cookie: '', suffix: '' },
  { label: 'owner Russel', cookie: 'sgc_role=T03', suffix: '' },
  { label: 'owner Prem', cookie: 'sgc_role=T02', suffix: '' },
  { label: 'review 20 Apr', cookie: '', suffix: '?asof=2025-04-20' },
];
let failed = 0; let total = 0;
for (const v of VARIANTS) {
  for (const p of PAGES) {
    total++;
    let status = 0; let text = '';
    try {
      const res = await fetch(BASE + p + v.suffix, { headers: v.cookie ? { cookie: v.cookie } : {}, signal: AbortSignal.timeout(60000) });
      status = res.status; text = await res.text();
    } catch (e) { text = String(e); }
    const bad = status !== 200 || /Could not load data|The database is behind the app|Application error|Internal Server Error/.test(text);
    if (bad) {
      failed++;
      const m = text.match(/(Could not load data: [^<]{0,140}|The database is behind the app[^<]{0,80}|Application error[^<]{0,80}|Internal Server Error)/);
      console.log(`  ✖ [${v.label}] ${p}${v.suffix} -> ${status}${m ? ' ' + m[1] : ''}`);
    }
  }
}
console.log(`${total - failed} of ${total} page loads OK (${PAGES.length} pages x ${VARIANTS.length} views) on ${BASE}`);
process.exit(failed ? 1 : 0);
