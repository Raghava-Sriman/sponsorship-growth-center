import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Every metric is a SQL function. The UI and the chatbot both go through rpc(), which only calls allow-listed functions.
//   DATA_BACKEND=pglite -> in-memory Postgres seeded from data/Sponsor_Dataset.xlsx (local runs without Supabase)
//   default             -> Supabase via the service-role key (server only; never sent to the browser)

export const RPC_FUNCTIONS = [
  'get_targets', 'get_funnel', 'compare_campaigns', 'get_reply_rates_by_touch', 'get_follow_up_summary',
  'list_idle_qualified', 'get_idle_qualified_summary', 'list_stale_opportunities', 'get_deal_stats', 'get_cash_position', 'list_tasks',
  'get_assumptions', 'describe_schema', 'get_owner_workload', 'list_owners', 'get_projection', 'get_decision_flags',
  'get_proposal_sla', 'get_warm_intake', 'get_lost_deal_pricing', 'opportunities_asof', 'list_activations',
  'plan_2026', 'get_target_trend', 'list_payments',
  // writes
  'change_opportunity_stage', 'change_qualification', 'create_tasks', 'update_task', 'update_payment', 'update_assumption',
] as const;
export type RpcName = (typeof RPC_FUNCTIONS)[number];

type Row = Record<string, unknown>;

type PgliteLike = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }> };

declare global {
  var __sgcPglite: Promise<PgliteLike> | undefined;
  var __sgcSupabase: SupabaseClient | undefined;
}

async function pglite(): Promise<PgliteLike> {
  if (!global.__sgcPglite) {
    global.__sgcPglite = (async () => {
      const { connect, seedDatabase } = await import('../../scripts/lib/db.mjs');
      const db = await connect('local');
      await seedDatabase(db);
      return db as PgliteLike;
    })();
  }
  return global.__sgcPglite;
}

function supabase(): SupabaseClient {
  if (!global.__sgcSupabase) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('Supabase env vars missing (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)');
    global.__sgcSupabase = createClient(url, key, { auth: { persistSession: false } });
  }
  return global.__sgcSupabase;
}

export async function rpc<T = Row>(fn: RpcName, args: Record<string, unknown> = {}): Promise<T[]> {
  if (!RPC_FUNCTIONS.includes(fn)) throw new Error(`Function not allowed: ${fn}`);
  const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
  if (process.env.DATA_BACKEND === 'pglite') {
    const db = await pglite();
    const keys = Object.keys(clean);
    keys.forEach((k) => { if (!/^[a-z_][a-z0-9_]*$/.test(k)) throw new Error(`Bad argument name ${k}`); });
    const sql = `select * from ${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
    const { rows } = await db.query(sql, keys.map((k) => {
      const v = clean[k];
      return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    }));
    return rows as T[]; // type parsers in scripts/lib/db.mjs already match PostgREST's shapes
  }
  const { data, error } = await supabase().rpc(fn, clean);
  if (error) throw new Error(`${fn}: ${error.message}`);
  if (data === null || data === undefined) return [];
  return (Array.isArray(data) ? data : [data]) as T[];
}

export async function rpcOne<T = Row>(fn: RpcName, args: Record<string, unknown> = {}): Promise<T | undefined> {
  return (await rpc<T>(fn, args))[0];
}
