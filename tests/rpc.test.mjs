// Every database function the app calls must exist with a matching signature.
// Static scan of the code (pages, components, API routes, chat tools) for rpc('name', { args }) / rpcOne / q / cachedRpc calls and the
// RPC allow-list, then a check against the real functions: every argument passed must exist, every argument without a default must be passed.
// TEST_TARGET=local (default): fresh PGlite. TEST_TARGET=remote: the live Supabase project through the PostgREST schema (needs the service key in .env.local).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { connect, seedDatabase } from '../scripts/lib/db.mjs';

const TARGET = process.env.TEST_TARGET || 'local';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/[.](ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

// Keys of an object literal body: split on top-level commas; "key: value" gives key, a shorthand "key" is the key itself.
function topLevelKeys(body) {
  const parts = []; let depth = 0; let cur = ''; let q = '';
  for (const ch of body) {
    if (q) { cur += ch; if (ch === q) q = ''; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean).map((p) => p.split(':')[0].trim()).filter((k) => /^[A-Za-z_][A-Za-z_0-9]*$/.test(k));
}

// name -> { argSets: Set<string>[], dynamic: boolean }
function scan() {
  const calls = new Map();
  const add = (name, keys) => {
    const c = calls.get(name) ?? { argSets: [], files: new Set() };
    if (keys) c.argSets.push(keys);
    calls.set(name, c);
  };
  const callRe = /(?:rpc|rpcOne|q|cachedRpc)(?:<[^>(]*>)?[(][ \t\r\n]*'([a-z_0-9]+)'[ \t\r\n]*(?:,[ \t\r\n]*([{][^}]*[}]))?/g;
  for (const dir of ['app', 'components', 'lib']) {
    for (const f of walk(path.join(ROOT, dir))) {
      const src = fs.readFileSync(f, 'utf8');
      let m;
      while ((m = callRe.exec(src))) {
        const name = m[1];
        let keys = null;
        if (m[2] !== undefined) {
          const body = m[2].slice(1, -1);
          if (!body.includes('...')) {
            keys = new Set(topLevelKeys(body));
          }
        } else keys = new Set();
        add(name, keys);
      }
    }
  }
  // the allow-list and the write actions
  const dbts = fs.readFileSync(path.join(ROOT, 'lib/server/db.ts'), 'utf8');
  const list = dbts.slice(dbts.indexOf('RPC_FUNCTIONS'), dbts.indexOf('as const'));
  for (const m of list.matchAll(/'([a-z_0-9]+)'/g)) if (m[1] !== 'RPC_FUNCTIONS') add(m[1], null);
  const act = fs.readFileSync(path.join(ROOT, 'app/api/actions/route.ts'), 'utf8');
  for (const m of act.matchAll(/fn: '([a-z_0-9]+)'/g)) add(m[1], null);
  return calls;
}

let sig; // name -> [{ params: Map(name -> hasDefault) }]
let db;
before(async () => {
  sig = new Map();
  if (TARGET === 'local') {
    db = await connect('local');
    await seedDatabase(db);
    const { rows } = await db.query(`
      select r.routine_name name, r.specific_name sn, p.parameter_name pn, (p.parameter_default is not null) has_default
      from information_schema.routines r left join information_schema.parameters p on p.specific_name = r.specific_name and p.parameter_mode = 'IN'
      where r.routine_schema = 'public' and r.routine_type = 'FUNCTION'`);
    const bySn = new Map();
    for (const r of rows) {
      const e = bySn.get(r.sn) ?? { name: r.name, params: new Map() };
      if (r.pn) e.params.set(r.pn, r.has_default);
      bySn.set(r.sn, e);
    }
    for (const e of bySn.values()) sig.set(e.name, [...(sig.get(e.name) ?? []), { params: e.params }]);
  } else {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL.trim(); const key = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
    const res = await fetch(`${url}/rest/v1/`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    assert.equal(res.status, 200, 'could not read the PostgREST schema');
    const spec = await res.json();
    for (const [p, v] of Object.entries(spec.paths ?? {})) {
      if (!p.startsWith('/rpc/')) continue;
      const body = (v.post?.parameters ?? []).find((x) => x.in === 'body');
      const params = new Map();
      const schema = body?.schema?.properties ?? {};
      const required = new Set(body?.schema?.required ?? []);
      for (const k of Object.keys(schema)) params.set(k, !required.has(k));
      sig.set(p.slice(5), [{ params }]);
    }
  }
});
after(async () => db && (await db.close()));


// Read functions (everything before the "// writes" comment in the allow-list) whose only required argument is as_of (or none) are really called.
function readFunctions() {
  const dbts = fs.readFileSync(path.join(ROOT, 'lib/server/db.ts'), 'utf8');
  const start = dbts.indexOf('RPC_FUNCTIONS'); const end = dbts.indexOf('as const', start);
  const list = dbts.slice(start, end);
  const reads = list.slice(0, list.indexOf('// writes'));
  return [...reads.matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]).filter((n) => n !== 'RPC_FUNCTIONS');
}
describe(`every read RPC the app uses can be called (${TARGET})`, () => {
  test('each read function with only an as_of argument returns without error for 15 Mar 2025 and 20 Apr 2025', async () => {
    const problems = []; let called = 0;
    for (const name of readFunctions()) {
      const overloads = sig.get(name);
      if (!overloads) { problems.push(name + ': does not exist'); continue; }
      const o = overloads.find((x) => [...x.params].every(([k, def]) => def || k === 'as_of'));
      if (!o) continue; // needs other required arguments: covered by the signature test
      for (const day of ['2025-03-15', '2025-04-20']) {
        try {
          if (TARGET === 'local') {
            await db.query(`select * from ${name}(${o.params.has('as_of') ? "as_of => '" + day + "'" : ''})`);
          } else {
            const url = process.env.NEXT_PUBLIC_SUPABASE_URL.trim(); const key = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
            const res = await fetch(url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify(o.params.has('as_of') ? { as_of: day } : {}) });
            if (!res.ok) throw new Error(res.status + ' ' + (await res.text()).slice(0, 120));
          }
          called++;
        } catch (e) { problems.push(name + ' (' + day + '): ' + (e instanceof Error ? e.message : e)); }
      }
    }
    assert.ok(called > 100, 'only ' + called + ' calls ran');
    assert.deepEqual(problems, [], '\n' + problems.join('\n'));
  });
});

describe(`RPC signatures used by the app (${TARGET})`, () => {
  test('the scan finds the calls (guards against a broken regex)', () => {
    const calls = scan();
    assert.ok(calls.size > 80, `only ${calls.size} functions found`);
    for (const n of ['get_targets', 'get_tier_inventory', 'get_rebalance_plan', 'get_monday_brief', 'change_opportunity_stage']) assert.ok(calls.has(n), n);
  });
  test('every function exists, every argument passed exists, every argument without a default is passed', () => {
    const calls = scan();
    const problems = [];
    for (const [name, c] of [...calls].sort()) {
      const overloads = sig.get(name);
      if (!overloads) { problems.push(`${name}: function does not exist`); continue; }
      for (const keys of c.argSets) {
        const ok = overloads.some((o) => [...keys].every((k) => o.params.has(k)) && [...o.params].every(([k, def]) => def || keys.has(k)));
        if (!ok) problems.push(`${name}: called with (${[...keys].join(', ') || 'no arguments'}) but defined as (${overloads.map((o) => [...o.params].map(([k, d]) => k + (d ? '?' : '')).join(', ')).join(' | ') || 'no arguments'})`);
      }
    }
    assert.deepEqual(problems, [], '\n' + problems.join('\n'));
  });
});
