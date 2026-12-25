// Saves every table of the live database to JSON files before a change, using the service key in .env.local.
// Usage: node scripts/backup-live.mjs   (writes .tmp/backup-live/<table>.json; .tmp is not committed)
import fs from 'node:fs';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_ || !KEY) { console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed in .env.local'); process.exit(2); }
const headers = { apikey: KEY, authorization: `Bearer ${KEY}` };
const spec = await (await fetch(`${URL_}/rest/v1/`, { headers })).json();
const tables = Object.keys(spec.definitions ?? {}).sort();
const out = '.tmp/backup-live';
fs.mkdirSync(out, { recursive: true });
let failed = 0;
for (const table of tables) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    // Ordered by the first column, so pages cannot skip or repeat rows.
    const order = Object.keys(spec.definitions[table].properties)[0];
    const res = await fetch(`${URL_}/rest/v1/${table}?select=*&order=${order}`, { headers: { ...headers, prefer: 'count=exact', range: `${from}-${from + 999}` } });
    if (!res.ok) { console.log('FAIL', table, res.status); failed++; break; }
    const page = await res.json();
    rows.push(...page);
    const total = Number(res.headers.get('content-range')?.split('/')[1]);
    if (page.length < 1000) {
      if (rows.length !== total) { console.log('FAIL', table, `saved ${rows.length} of ${total}`); failed++; }
      break;
    }
  }
  fs.writeFileSync(`${out}/${table}.json`, JSON.stringify(rows));
  console.log(table, rows.length);
}
console.log(`${tables.length} tables, ${failed} failed, saved in ${out}`);
process.exit(failed ? 1 : 0);
