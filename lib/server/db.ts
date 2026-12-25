import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { displayDeep } from '../names';
import logicVersion from './logic-version.json';
import { COPY_COOKIE, COPY_ONLY_WRITES, DEMO_WRITES, NEVER_FROM_APP, SESSION_COOKIE, SHARED_FNS, validSid } from './scope';

// Every metric is a SQL function. The UI and the chatbot both go through rpc(), which only calls allow-listed functions.
//   DATA_BACKEND=pglite -> in-memory Postgres seeded from data/Sponsor_Dataset.xlsx (local runs without Supabase)
//   default             -> Supabase via the service-role key (server only; never sent to the browser)

export const RPC_FUNCTIONS = [
  'get_targets', 'get_funnel', 'compare_campaigns', 'get_reply_rates_by_touch', 'get_follow_up_summary',
  'list_idle_qualified', 'get_idle_qualified_summary', 'list_stale_opportunities', 'get_deal_stats', 'get_cash_position', 'get_cash_pace', 'get_cash_target', 'get_edit_snapshots', 'get_headline', 'get_population', 'get_rule_actions', 'list_tasks',
  'get_assumptions', 'describe_schema', 'get_owner_workload', 'list_owners', 'get_forecast_deals', 'get_decision_flags',
  'get_proposal_sla', 'get_warm_intake', 'get_lost_deal_pricing', 'opportunities_asof', 'list_activations',
  'plan_2026', 'get_target_trend', 'list_payments', 'get_settings', 'get_flag_thresholds', 'get_pace', 'get_seven_day_rule',
  'get_inbound_page', 'get_top_actions', 'get_findings', 'get_decision_rules', 'get_outreach_context', 'get_renewals', 'list_deliverables', 'get_deadlines', 'get_deadline_strategy', 'get_team', 'get_audience', 'plan_bets', 'plan_capacity', 'get_considered_bets', 'get_top_action', 'get_stage_close_rates', 'get_forecast_stages', 'get_forecast_backtest', 'get_forecast', 'get_review_summary',
  'get_cold_unqualified', 'get_kind_overlap', 'get_initiatives', 'get_budget_summary', 'list_costs', 'get_data_checks',
  'explain_change', 'replay_weeks', 'get_replay_week', 'get_backtest', 'get_monday_brief', 'get_edit_log', 'get_import_log',
  'what_if_proposals', 'list_campaigns', 'plan_scenarios', 'get_tier_inventory', 'get_payment_terms_test', 'get_payment_policy_test', 'get_team_roles', 'get_rebalance_plan', 'get_todo_suggestions', 'get_todo_progress', 'get_team_completion',
  'get_cash_plan', 'get_payment_terms_kpi', 'get_segments', 'get_sponsor_report', 'get_cutoff_snapshot', 'get_cycle_times', 'list_opportunity_tiers',
  'list_receipts', 'get_table_versions', 'get_read_results', 'get_rpc_deps', 'get_data_version', 'get_chat_cache', 'get_replay_store', 'get_loop_status', 'get_llm_usage',
  // writes
  'put_chat_cache', 'llm_reserve', 'llm_mark_exhausted', 'visitor_take', 'loop_mark', 'refresh_replay_store',
  'record_payment', 'record_refund', 'verify_payment', 'record_edit_snapshot', 'put_read_result',
  'change_opportunity_stage', 'change_qualification', 'create_tasks', 'update_task', 'update_payment', 'update_assumption',
  'update_setting', 'update_flag_threshold', 'update_initiative', 'upsert_budget', 'upsert_cost', 'delete_cost', 'upsert_campaign',
  'reset_demo_data', 'update_renewal', 'update_deliverable', 'clear_all_data', 'record_import', 'seed_app_data',
  'assign_tier', 'open_opportunity', 'todo_accept', 'todo_dismiss', 'create_renewal_task', 'new_deal', 'close_deal', 'list_brands', 'list_deal_details',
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

// Who/when for the edit log: sent as request headers (PostgREST exposes them to SQL as request.headers).
// sid / copy: the visitor's demo session. Left out, they are read from the request's cookies; route handlers that have just
// created a session or written to a copy pass them explicitly.
export type WriteContext = { actor?: string; asOf?: string; sid?: string; copy?: string | null };
export type Scope = { sid: string | null; copy: string | null };

// The visitor behind the current request. Outside a request (scripts, build) there is none.
export async function visitorScope(): Promise<Scope> {
  try {
    const { cookies } = await import('next/headers');
    const jar = await cookies();
    const sid = jar.get(SESSION_COOKIE)?.value;
    return validSid(sid) ? { sid, copy: jar.get(COPY_COOKIE)?.value ?? null } : { sid: null, copy: null };
  } catch { return { sid: null, copy: null }; }
}

function headersFor(ctx?: WriteContext): Record<string, string> {
  const h: Record<string, string> = {};
  if (ctx?.actor) h['x-sgc-actor'] = ctx.actor.slice(0, 80);
  if (ctx?.asOf && /^\d{4}-\d{2}-\d{2}$/.test(ctx.asOf)) h['x-sgc-asof'] = ctx.asOf;
  return h;
}

function supabaseWith(headers: Record<string, string>): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase env vars missing (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)');
  return createClient(url, key, { auth: { persistSession: false }, global: { headers } });
}

// ---------- read cache per (function, arguments, data version) ----------
// Read functions are pure given the data, so a result is reused until the data version changes (any write bumps it, see sql/08_chat.sql).
// The version is re-read at most every VERSION_TTL_MS, and a write through this server clears everything at once, so a page never shows
// data older than its own last write and at most VERSION_TTL_MS older than a write made elsewhere. Identical concurrent calls share one query.
const FIRST_WRITE = RPC_FUNCTIONS.indexOf('put_chat_cache');
// state that changes without a data-version bump is never cached; ops writes that do not change data never clear the cache
const NEVER_CACHE = new Set<string>(['get_read_results', 'get_edit_snapshots', 'get_table_versions', 'get_rpc_deps', 'get_data_version', 'get_chat_cache', 'get_edit_log', 'get_import_log', 'get_replay_store', 'get_loop_status', 'get_llm_usage']);
const OPS_WRITES = new Set<string>(['put_read_result', 'record_edit_snapshot', 'put_chat_cache', 'llm_reserve', 'llm_mark_exhausted', 'visitor_take', 'loop_mark', 'refresh_replay_store']);
const READS_IN_WRITE_LIST = new Set<string>(['list_brands', 'list_deal_details']); // read-only lists kept beside the New deal writes
const isRead = (fn: RpcName) => (RPC_FUNCTIONS.indexOf(fn) < FIRST_WRITE || READS_IN_WRITE_LIST.has(fn)) && !NEVER_CACHE.has(fn);
const VERSION_TTL_MS = 1500;
let versionMemo: { at: number; v: Promise<number | null> } | null = null;
const readCache = new Map<string, Promise<unknown[]>>();
export const rpcTimings: { fn: string; ms: number; cached: boolean }[] = [];
function currentVersion(): Promise<number | null> {
  if (versionMemo && Date.now() - versionMemo.at < VERSION_TTL_MS) return versionMemo.v;
  const v = rawRpc('get_data_version', {}).then((r) => {
    const x = r[0] as unknown;
    const n = Number(typeof x === 'object' && x ? Object.values(x as object)[0] : x);
    return Number.isFinite(n) ? n : null;
  }).catch(() => null);
  versionMemo = { at: Date.now(), v };
  return v;
}
// A write no longer clears the read cache. Each entry is keyed by the versions of the tables its function reads (get_rpc_deps), so only the
// entries whose tables changed miss; the rest keep serving. Functions without a known dependency list fall back to the global data version.
type Deps = Map<string, { tables: string[]; all: boolean }>;
let depsMemo: { at: number; p: Promise<Deps> } | null = null;
const DEPS_TTL_MS = 10 * 60 * 1000;
function depsMap(): Promise<Deps> {
  if (depsMemo && Date.now() - depsMemo.at < DEPS_TTL_MS) return depsMemo.p;
  const p = rawRpc<{ fn: string; tables: string[] | null; all_tables: boolean }>('get_rpc_deps', {}).then((rows) => {
    const m: Deps = new Map();
    for (const r of rows) m.set(r.fn, { tables: r.tables ?? [], all: Boolean(r.all_tables) });
    return m;
  }).catch(() => new Map() as Deps);
  depsMemo = { at: Date.now(), p };
  return p;
}
let tvMemo: { at: number; p: Promise<Map<string, number> | null> } | null = null;
function tableVersions(): Promise<Map<string, number> | null> {
  if (tvMemo && Date.now() - tvMemo.at < VERSION_TTL_MS) return tvMemo.p;
  const p = rawRpc<{ tbl: string; v: number | string }>('get_table_versions', {}).then((rows) => new Map(rows.map((r) => [r.tbl, Number(r.v)] as [string, number]))).catch(() => null);
  tvMemo = { at: Date.now(), p };
  return p;
}
async function cacheKeyFor(fn: string, args: Record<string, unknown>): Promise<string | null> {
  const [d, tv] = await Promise.all([depsMap(), tableVersions()]);
  const dep = d.get(fn);
  if (dep && !dep.all && dep.tables.length > 0 && tv) return `L${logicVersion.logic_version}|t:${dep.tables.map((t) => `${t}=${tv.get(t) ?? 0}`).join(',')}|${fn}|${JSON.stringify(args)}`;
  const version = await currentVersion();
  return version === null ? null : `L${logicVersion.logic_version}|${version}|${fn}|${JSON.stringify(args)}`;
}
function noteWrite() { versionMemo = null; tvMemo = null; }

// Shared (database) read cache: lookups made in the same moment are sent as one query.
let sharedQueue: { key: string; resolve: (v: unknown[] | undefined) => void }[] = [];
let sharedTimer: ReturnType<typeof setTimeout> | null = null;
function sharedGet(key: string): Promise<unknown[] | undefined> {
  return new Promise((resolve) => {
    sharedQueue.push({ key, resolve });
    if (!sharedTimer) sharedTimer = setTimeout(async () => {
      const batch = sharedQueue; sharedQueue = []; sharedTimer = null;
      let found = new Map<string, unknown[]>();
      try {
        const rows = await rawRpc<{ key: string; value: unknown[] }>('get_read_results', { p_keys: batch.map((b) => b.key) });
        found = new Map(rows.map((r) => [r.key, r.value]));
      } catch { /* a failed lookup only means the result is computed */ }
      for (const b of batch) b.resolve(found.get(b.key));
    }, 4);
  });
}
function sharedPut(key: string, value: unknown[]) {
  try { if (JSON.stringify(value).length > 400_000) return; } catch { return; }
  void rawRpc('put_read_result', { p_key: key, p_value: value }).catch(() => undefined);
}

// Runs a function inside the visitor's private copy. null: there is no copy (never edited, or expired after a day).
async function inCopy<T>(sid: string, fn: RpcName, args: Record<string, unknown>, write: boolean, ctx?: WriteContext): Promise<T[] | null> {
  const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
  const [raw] = await rawRpcSource<Row>('session_call' as RpcName, { p_sid: sid, p_fn: fn, p_args: clean, p_write: write }, ctx);
  const r = (raw?.session_call ?? raw) as { found: boolean; rows?: T[] };
  return r?.found ? displayDeep(r.rows ?? []) : null;
}

export async function dropSession(sid: string): Promise<void> {
  if (!validSid(sid)) return;
  await rawRpcSource('session_drop' as RpcName, { p_sid: sid });
}
export async function cleanupSessions(): Promise<void> { await rawRpcSource('session_cleanup' as RpcName, {}); }

function remember(key: string, load: () => Promise<unknown[]>): Promise<unknown[]> {
  let p = readCache.get(key);
  if (!p) {
    p = load().catch((e) => { readCache.delete(key); throw e; });
    readCache.set(key, p);
    if (readCache.size > 3000) readCache.delete(readCache.keys().next().value as string);
  }
  return p;
}

export async function rpc<T = Row>(fn: RpcName, args: Record<string, unknown> = {}, ctx?: WriteContext): Promise<T[]> {
  if (!RPC_FUNCTIONS.includes(fn)) throw new Error(`Function not allowed: ${fn}`);
  if (NEVER_FROM_APP.has(fn)) throw new Error(`Function not allowed from the app: ${fn}`);
  const t0 = Date.now();
  const scope: Scope = SHARED_FNS.has(fn) ? { sid: null, copy: null } : ctx?.sid ? { sid: ctx.sid, copy: ctx.copy ?? null } : await visitorScope();

  if (DEMO_WRITES.has(fn)) {
    if (!validSid(scope.sid)) throw new Error('No demo session. Allow cookies for this site and try again.');
    const rows = await inCopy<T>(scope.sid, fn, args, true, ctx);
    if (rows === null) throw new Error('The demo copy could not be created');
    return rows;
  }
  if (COPY_ONLY_WRITES.has(fn)) return scope.sid && scope.copy ? (await inCopy<T>(scope.sid, fn, args, false, ctx)) ?? [] : [];

  if (scope.sid && scope.copy) {
    const sid = scope.sid;
    const read = () => inCopy<T>(sid, fn, args, false);
    const rows = isRead(fn) && !ctx?.actor && process.env.RPC_CACHE !== 'off'
      ? await remember(`C|${logicVersion.logic_version}|${sid}|${scope.copy}|${fn}|${JSON.stringify(args)}`, async () => (await read()) ?? [NO_COPY])
      : (await read()) ?? [NO_COPY];
    if (rows[0] !== NO_COPY) return rows as T[];
    // the copy has expired: fall through to the shared data
  }

  if (!isRead(fn) || ctx?.actor || process.env.RPC_CACHE === 'off') {
    try { return await rawRpc<T>(fn, args, ctx); }
    finally { if (!isRead(fn) && !NEVER_CACHE.has(fn) && !OPS_WRITES.has(fn)) noteWrite(); rpcTimings.push({ fn, ms: Date.now() - t0, cached: false }); }
  }
  const key = await cacheKeyFor(fn, args);
  if (key === null) return rawRpc<T>(fn, args, ctx);
  const hit = readCache.has(key);
  const p = remember(key, async () => {
    const shared = await sharedGet(key);
    if (shared !== undefined) return shared;
    const v = await rawRpc<T>(fn, args);
    sharedPut(key, v as unknown[]);
    return v as unknown[];
  });
  try { return (await p) as T[]; }
  finally { rpcTimings.push({ fn, ms: Date.now() - t0, cached: hit }); if (rpcTimings.length > 500) rpcTimings.splice(0, 250); }
}
const NO_COPY = Symbol('no copy') as unknown as Row;

// At most MAX_DB_CALLS database calls in flight per server instance. A cold page used to fire 25 queries at once; on the free database that
// starved the CPU and some of them took 10 to 15 s (see postgres logs, 28 Nov). A short queue is much faster than a pile-up.
const MAX_DB_CALLS = 2;
let dbInFlight = 0;
const dbWaiters: (() => void)[] = [];
async function limited<T>(f: () => PromiseLike<T>): Promise<T> {
  if (dbInFlight >= MAX_DB_CALLS) await new Promise<void>((r) => dbWaiters.push(r));
  dbInFlight++;
  try { return await f(); } finally { dbInFlight--; dbWaiters.shift()?.(); }
}

// Display names (lib/names.ts) are applied to every result here, once, so the cache holds display names and source rows stay untouched.
async function rawRpc<T = Row>(fn: RpcName, args: Record<string, unknown> = {}, ctx?: WriteContext): Promise<T[]> {
  return displayDeep(await rawRpcSource<T>(fn, args, ctx));
}

async function rawRpcSource<T = Row>(fn: RpcName, args: Record<string, unknown> = {}, ctx?: WriteContext): Promise<T[]> {
  const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
  if (process.env.DATA_BACKEND === 'pglite') {
    const db = await pglite();
    const keys = Object.keys(clean);
    keys.forEach((k) => { if (!/^[a-z_][a-z0-9_]*$/.test(k)) throw new Error(`Bad argument name ${k}`); });
    await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify(headersFor(ctx))]);
    const sql = `select * from ${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
    const { rows } = await db.query(sql, keys.map((k) => {
      const v = clean[k];
      return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    }));
    return rows as T[]; // type parsers in scripts/lib/db.mjs already match PostgREST's shapes
  }
  const client = ctx ? supabaseWith(headersFor(ctx)) : supabase();
  const tq = Date.now(); let started = tq;
  let { data, error } = await limited(() => { started = Date.now(); return client.rpc(fn, clean); });
  const tEnd = Date.now();
  if (tEnd - tq > 1500) console.warn(`[slow-rpc] ${fn} total=${tEnd - tq}ms queue=${started - tq}ms db+network=${tEnd - started}ms`);
  // A read that hits the database's statement timeout under a burst of cold queries (e.g. right after a reset) is retried once.
  if (error && !ctx && /statement timeout|canceling statement/i.test(error.message)) {
    await new Promise((r) => setTimeout(r, 400));
    ({ data, error } = await limited(() => client.rpc(fn, clean)));
  }
  if (error) throw new Error(`${fn}: ${error.message}`);
  if (data === null || data === undefined) return [];
  return (Array.isArray(data) ? data : [data]) as T[];
}

// Bulk insert into a SOURCE table (used only by the dataset re-seed). Table names are allow-listed.
const SOURCE_TABLES = ['read_me', 'field_guide', 'event', 'targets', 'brands', 'sponsor_contacts', 'sponsor_campaigns',
  'sponsor_interactions', 'brand_qualification', 'partner_opportunities', 'opportunity_history', 'sponsor_activations'] as const;

export async function insertRows(table: string, columns: string[], rows: Record<string, unknown>[]): Promise<void> {
  if (!(SOURCE_TABLES as readonly string[]).includes(table)) throw new Error(`Table not allowed: ${table}`);
  columns.forEach((c) => { if (!/^[a-z_][a-z0-9_]*$/.test(c)) throw new Error(`Bad column ${c}`); });
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    if (process.env.DATA_BACKEND === 'pglite') {
      const db = await pglite();
      const cols = columns.map((c) => `"${c}"`).join(', ');
      await db.query(`insert into ${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::${table}, $1::jsonb)`, [JSON.stringify(chunk)]);
    } else {
      const { error } = await supabase().from(table).insert(chunk);
      if (error) throw new Error(`${table}: ${error.message}`);
    }
  }
}

export async function rpcOne<T = Row>(fn: RpcName, args: Record<string, unknown> = {}, ctx?: WriteContext): Promise<T | undefined> {
  return (await rpc<T>(fn, args, ctx))[0];
}
