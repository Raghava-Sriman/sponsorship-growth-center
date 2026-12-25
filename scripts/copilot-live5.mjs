// Five real questions against a running app: time to first streamed text, total time, who answered.
// Usage: node scripts/copilot-live5.mjs <url> [out.json]
import fs from 'node:fs';

const BASE = process.argv[2].replace(/\/$/, '');
const QUESTIONS = process.argv[4] ? process.argv.slice(4) : [
  'Are we on track to hit the partnership target?',
  'Which qualified brands have nobody sent a proposal to?',
  'How much sponsorship money have we actually received so far?',
  'Compare warm and cold campaigns for me.',
  'Draft tasks for the idle brands.',
];
const results = [];
for (const question of QUESTIONS) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' }, body: JSON.stringify({ message: question, contents: [], asOf: '2025-03-15' }) });
  let buffer = ''; let firstText = null; let deltas = 0; let last = null;
  const decoder = new TextDecoder();
  const read = (line) => {
    if (!line.trim()) return;
    const j = JSON.parse(line);
    if (j.delta !== undefined) { deltas++; firstText ??= (Date.now() - t0) / 1000; }
    else if (j.step === undefined && j.reset === undefined) last = j;
  };
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n'); buffer = lines.pop();
    lines.forEach(read);
  }
  read(buffer);
  const r = { question, http: res.status, seconds: (Date.now() - t0) / 1000, firstText, deltas, provider: last?.provider ?? null, model: last?.model ?? null, status: last?.status ?? null, dataOnly: last?.status === 'data_only', cached: Boolean(last?.cached), draftTasks: (last?.drafts ?? []).flatMap((d) => d.tasks).length, answer: String(last?.reply ?? last?.error ?? '').slice(0, 700) };
  results.push(r);
  console.log(`${r.seconds.toFixed(1)}s first=${r.firstText ?? '-'} ${r.provider ?? (r.dataOnly ? 'DATA-ONLY' : '?')} ${r.model ?? ''} draft=${r.draftTasks}${r.cached ? ' cached' : ''} | ${question}`);
  console.log('     ' + r.answer.replace(/\s+/g, ' ').slice(0, 230));
}
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(results, null, 1));
