// Resets everything the app (or a demo run) changed in Supabase back to the seeded state:
// removes app-inserted history rows (recorded_by = 'app'), deletes all tasks, re-seeds assumptions and simulated payments.
// Source dataset rows are never touched. Usage: npm run reset
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { createClient } from '@supabase/supabase-js';

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
must(await sb.from('opportunity_history').delete().eq('recorded_by', 'app'), 'opportunity_history');
must(await sb.from('brand_qualification').delete().eq('recorded_by', 'app'), 'brand_qualification');
must(await sb.from('tasks').delete().gt('id', 0), 'tasks');
must(await sb.rpc('seed_assumptions'), 'seed_assumptions');
must(await sb.rpc('seed_payments'), 'seed_payments');
const { data } = must(await sb.rpc('get_targets', { as_of: '2025-04-20' }), 'check');
console.log('Reset done. As of 20 Apr 2025:', { confirmed: data[0].partnerships_actual, target: data[0].partnerships_goal, qualified: data[0].qualified_actual });
