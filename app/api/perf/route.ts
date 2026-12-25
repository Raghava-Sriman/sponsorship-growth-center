import { NextResponse } from 'next/server';
import { rpc, RPC_FUNCTIONS, type RpcName } from '@/lib/server/db';
import { isDeployed } from '@/lib/server/guard';

// Speed measurement: times every read RPC the pages use, from inside the Vercel function (so it includes the network hop to Supabase).
// Each function runs twice: "cold" (read cache bypassed) and "cached" (the per-data-version read cache in rpc()).
// Returns JSON plus a Server-Timing header. Read-only; no data changes.
const D = '2025-03-15';
const ARGS: Partial<Record<RpcName, Record<string, unknown>>> = {
  list_tasks: { as_of: D }, explain_change: { date_a: '2025-03-08', date_b: D }, list_stale_opportunities: { as_of: D, days: 14 },
  get_target_trend: { p_to: D, step_days: 7 }, list_payments: { as_of: D }, get_outreach_context: { p_brand: 'Cedar Learning', as_of: D },
};
const NO_ARGS = new Set(['get_assumptions', 'describe_schema', 'list_owners', 'plan_2026', 'get_settings', 'get_flag_thresholds', 'get_renewals', 'plan_bets', 'plan_capacity',
  'get_considered_bets', 'get_stage_close_rates', 'get_forecast_backtest', 'get_data_checks', 'replay_weeks', 'get_backtest', 'list_campaigns', 'plan_scenarios',
  'get_payment_terms_test', 'get_team_roles', 'get_cutoff_snapshot', 'list_costs']);
const SKIP = new Set(['get_data_version', 'get_chat_cache', 'get_edit_log', 'get_import_log', 'get_stage_close_rates']);

export async function GET(req: Request) {
  // Runs ~100 uncached queries per call, so it is not public: on a deployment it needs the CRON_SECRET bearer token.
  const secret = process.env.CRON_SECRET;
  if (isDeployed() && (!secret || req.headers.get('authorization') !== `Bearer ${secret}`)) return new NextResponse(null, { status: 404 });
  const only = new URL(req.url).searchParams.get('fn');
  const first = RPC_FUNCTIONS.indexOf('put_chat_cache');
  const fns = (RPC_FUNCTIONS.slice(0, first) as RpcName[]).filter((f) => !SKIP.has(f) && (!only || f === only));
  const t0 = Date.now();
  const out: { fn: string; cold_ms: number; cached_ms: number; error?: string }[] = [];
  const ping0 = Date.now();
  await rpc('get_data_version').catch(() => null);
  const pingMs = Date.now() - ping0;
  for (const fn of fns) {
    const args = ARGS[fn] ?? (NO_ARGS.has(fn) ? {} : { as_of: D });
    let cold = 0; let cached = 0; let error: string | undefined;
    try {
      process.env.RPC_CACHE = 'off'; const a = Date.now(); await rpc(fn, args); cold = Date.now() - a;
      process.env.RPC_CACHE = ''; await rpc(fn, args); const b = Date.now(); await rpc(fn, args); cached = Date.now() - b;
    } catch (e) { error = e instanceof Error ? e.message.slice(0, 120) : String(e); } finally { process.env.RPC_CACHE = ''; }
    out.push({ fn, cold_ms: cold, cached_ms: cached, ...(error ? { error } : {}) });
  }
  const region = process.env.VERCEL_REGION ?? 'local';
  const timing = [`db_ping;dur=${pingMs}`, ...out.map((r) => `${r.fn};dur=${r.cold_ms};desc="cold"`)].join(', ');
  return NextResponse.json({ region, db_ping_ms: pingMs, total_ms: Date.now() - t0, rpcs: out },
    { headers: { 'Server-Timing': timing.slice(0, 7000), 'cache-control': 'no-store' } });
}
