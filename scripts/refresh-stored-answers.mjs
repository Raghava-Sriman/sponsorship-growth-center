// Refreshes data/stored_answers.json after a SQL change, with no AI call: starts `next dev` (in-memory data, LLM_MOCK=1), replays each
// stored answer's exact tool calls through the real tools, puts the new tool results into the stored turn, and stamps the current
// logic version (lib/server/logic-version.json). The reply text is NOT rewritten: the script prints every number in the old and new
// tool results that differ, so a person checks the reply still holds (fix the reply or drop the answer if not).
// Usage: node scripts/refresh-stored-answers.mjs
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const PORT = 3078; const BASE = `http://localhost:${PORT}`;
const FILE = 'data/stored_answers.json';
const logic = JSON.parse(fs.readFileSync('lib/server/logic-version.json', 'utf8')).logic_version;
const srv = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['next', 'dev', '-p', String(PORT)], {
  env: { ...process.env, DATA_BACKEND: 'pglite', LLM_MOCK: '1' }, stdio: 'ignore', shell: process.platform === 'win32',
});
const stop = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(srv.pid), '/T', '/F']); else srv.kill(); } catch { /* gone */ } };
const wait = async () => { for (let i = 0; i < 180; i++) { try { if ((await fetch(`${BASE}/api/tour?asof=2025-03-15`)).ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 1000)); } throw new Error('dev server did not start'); };

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
try {
  await wait();
  for (const a of data.answers) {
    const calls = a.turn.flatMap((c) => c.parts ?? []).filter((p) => p.functionCall).map((p) => ({ name: p.functionCall.name, args: p.functionCall.args ?? {} }));
    if (!calls.length) { console.log(`no tools: ${a.q}`); continue; }
    const contents = a.prior ? [{ role: 'user', parts: [{ text: a.prior }] }] : [];
    const res = await (await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: `[replay-tools:${JSON.stringify(calls)}]`, contents, asOf: a.as_of }) })).json();
    const fresh = (res.contents ?? []).flatMap((c) => c.parts ?? []).filter((p) => p.functionResponse);
    if (fresh.length !== calls.length) throw new Error(`${a.q}: expected ${calls.length} tool results, got ${fresh.length}`);
    let k = 0; const nums = (v) => new Set(JSON.stringify(v).match(/-?\d+(\.\d+)?/g) ?? []);
    for (const c of a.turn) for (let i = 0; i < (c.parts ?? []).length; i++) {
      if (!c.parts[i].functionResponse) continue;
      const before = nums(c.parts[i].functionResponse); const after = nums(fresh[k].functionResponse);
      const gone = [...before].filter((x) => !after.has(x)); const added = [...after].filter((x) => !before.has(x));
      if (gone.length || added.length) console.log(`${a.q} / ${fresh[k].functionResponse.name}: numbers gone ${gone.slice(0, 20).join(' ')} | new ${added.slice(0, 20).join(' ')}`);
      c.parts[i] = { functionResponse: fresh[k].functionResponse }; k++;
    }
    a.toolCalls = res.toolCalls ?? a.toolCalls;
    console.log(`refreshed: ${a.q} (${calls.length} tool calls)`);
  }
  data.logic_version = logic;
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
  console.log(`wrote ${FILE} with logic version ${logic}`);
} finally {
  stop();
}
