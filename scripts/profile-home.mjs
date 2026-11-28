// Profiles the home page's database calls the way the page makes them (two parallel batches), straight against Supabase.
// Usage: node scripts/profile-home.mjs [asof]. Read-only. Prints each call's time and the batch totals.
import dotenv from 'dotenv'; dotenv.config({ path: '.env.local', quiet: true });
import { createClient } from '@supabase/supabase-js';
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const D = process.argv[2] || '2025-03-15';
const B1 = [['get_targets', { as_of: D }], ['get_funnel', { as_of: D }], ['get_cash_position', { as_of: D }], ['get_decision_flags', { as_of: D }], ['get_target_trend', { p_to: D, step_days: 7 }],
  ['get_funnel', { as_of: D, p_kind: 'warm' }], ['get_funnel', { as_of: D, p_kind: 'cold' }], ['get_idle_qualified_summary', { as_of: D }], ['get_pace', { as_of: D }], ['get_forecast', { as_of: D }],
  ['get_forecast_stages', { as_of: D }], ['get_kind_overlap', { as_of: D }], ['get_cash_pace', { as_of: D }]];
const B2 = [['get_rule_actions', { as_of: D }], ['get_audience', { as_of: D }], ['get_team', { as_of: D }], ['get_top_actions', { as_of: D }], ['get_team_completion', { as_of: D }],
  ['list_brands', {}], ['list_campaigns', {}], ['list_owners', {}], ['get_tier_inventory', {}]];
const run = async (name, batch) => {
  const t0 = Date.now(); const rows = await Promise.all(batch.map(async ([fn, args]) => { const t = Date.now(); const { error } = await sb.rpc(fn, args); return [fn, Date.now() - t, error?.message]; }));
  console.log(`${name}: ${Date.now() - t0} ms wall`, rows.sort((a, b) => b[1] - a[1]).map((r) => `${r[0]} ${r[1]}${r[2] ? ' ERR ' + r[2] : ''}`).join(', '));
};
await run('batch 1', B1); await run('batch 2', B2);
