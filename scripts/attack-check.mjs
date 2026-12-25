// What an anonymous visitor can do to a running deployment-mode server. Exits 1 if anything that must be closed is open.
// Usage: node scripts/attack-check.mjs http://localhost:3217
const BASE = process.argv[2].replace(/\/$/, '');
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`); if (!ok) failed++; };

const jar = () => {
  const cookies = new Map();
  return async (path, init = {}) => {
    const res = await fetch(BASE + path, { ...init, redirect: 'manual', headers: { 'content-type': 'application/json', ...(cookies.size ? { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...init.headers } });
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) cookies.set(k, v); else cookies.delete(k); }
    return res;
  };
};
const post = (who, path, body) => who(path, { method: 'POST', body: JSON.stringify(body) });
const anon = jar();

for (const path of ['/api/dataset', '/data/Sponsor_Dataset.xlsx', '/Sponsor_Dataset.xlsx', '/data/Attendee_Dataset.xlsx', '/api/perf']) {
  const res = await anon(path);
  check(`GET ${path} serves nothing`, res.status === 404, res.status);
}
check('POST /api/dataset is closed', (await post(anon, '/api/dataset', {})).status === 404, 'status');
for (const action of ['clear_all_data', 'seed_app_data', 'import_dataset', 'record_import', 'reset_demo_data', 'constructor']) {
  const res = await post(anon, '/api/actions', { action });
  check(`action ${action} refused`, res.status >= 400, res.status);
}

const tasks = async (who) => (await (await who('/api/tasks')).json()).count;
const a = jar();
const b = jar();
const before = await tasks(anon);
const made = await post(a, '/api/actions', { action: 'create_tasks', args: { tasks: [{ title: 'Isolation probe', owner_id: 'T01', due_date: '2025-03-20' }] }, asOf: '2025-03-15' });
check('visitor A can add a task', made.status === 200, made.status);
check('A sees it', (await tasks(a)) === before + 1, `${await tasks(a)} vs ${before}`);
check('B does not', (await tasks(b)) === before, await tasks(b));
check('a new visitor does not', (await tasks(jar())) === before, await tasks(jar()));
check('A cannot reset B: B reset is a no-op for A', (await post(b, '/api/actions', { action: 'reset_demo', args: { confirm: 'RESET' } })).status === 200 && (await tasks(a)) === before + 1, await tasks(a));
await post(a, '/api/actions', { action: 'reset_demo', args: { confirm: 'RESET' } });
check('A reset clears A', (await tasks(a)) === before, await tasks(a));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
