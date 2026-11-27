// Loads the dataset into Supabase over the REST API with the secret (service-role) key.
// Prerequisite: run sql/supabase_setup.sql once in the Supabase SQL Editor (creates tables + functions).
// Usage: npm run seed:rest
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { createClient } from '@supabase/supabase-js';
import { readDataset } from './lib/dataset.mjs';
import { DATASET } from './lib/db.mjs';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local');
const sb = createClient(url, key, { auth: { persistSession: false } });

const LOAD_ORDER = ['read_me', 'field_guide', 'event', 'targets', 'brands', 'sponsor_contacts', 'sponsor_campaigns',
  'sponsor_interactions', 'brand_qualification', 'partner_opportunities', 'opportunity_history', 'sponsor_activations'];

const probe = await sb.from('event').select('event_name').limit(1);
if (probe.error) {
  console.error(`Supabase tables not found (${probe.error.message}).\nRun sql/supabase_setup.sql in the Supabase SQL Editor first.`);
  process.exit(1);
}
const { tables, report } = await readDataset(DATASET);
for (const t of LOAD_ORDER) {
  const rows = tables[t].rows;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from(t).upsert(rows.slice(i, i + 500));
    if (error) throw new Error(`${t}: ${error.message}`);
  }
  console.log(`  ${t}: ${rows.length} rows`);
}
for (const fn of ['seed_assumptions', 'seed_payments']) {
  const { data, error } = await sb.rpc(fn);
  if (error) throw new Error(`${fn}: ${error.message}`);
  if (fn === 'seed_payments') console.log(`  payments (simulated): ${data} invoices`);
}
console.table(report);
const { data: f, error } = await sb.rpc('get_funnel', { as_of: '2025-04-20' });
if (error) throw new Error(error.message);
const r = f[0];
console.log('Check as of 20 Apr 2025:', { prospects: r.prospects, positive: r.positive_reply_brands, qualified: r.qualified_brands,
  opportunities: r.opportunities, confirmed: r.confirmed, confirmed_value_inr: r.confirmed_value_inr });
