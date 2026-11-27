// Resets everything the app (or a demo run) changed in Supabase back to the seeded state by calling reset_demo_data():
// removes app-inserted history rows, tasks, new/edited campaigns and budgets; re-seeds settings, assumptions,
// thresholds, initiatives and simulated payments. Source dataset rows and the edit log are kept. Usage: npm run reset
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { createClient } from '@supabase/supabase-js';

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false }, global: { headers: { 'x-sgc-actor': 'system (npm run reset)' } } });
const r = await sb.rpc('reset_demo_data');
if (r.error) throw new Error(`reset_demo_data: ${r.error.message}`);
const { data, error } = await sb.rpc('get_targets', { as_of: '2025-03-15' });
if (error) throw new Error(error.message);
console.log('Reset done. As of 15 Mar 2025:', { confirmed: data[0].partnerships_actual, target: data[0].partnerships_goal, qualified: data[0].qualified_actual });
