// Which database calls belong to a visitor's private demo copy (sql/10_sessions.sql) and which are shared by everyone.
// tests/sessions.test.mjs fails if a function that writes is in none of these lists.

// Edits. They run only inside the visitor's own copy, which the first edit creates. Without a session they are refused.
export const DEMO_WRITES: ReadonlySet<string> = new Set([
  'record_payment', 'record_refund', 'verify_payment', 'change_opportunity_stage', 'change_qualification', 'create_tasks', 'update_task',
  'update_payment', 'update_assumption', 'update_setting', 'update_flag_threshold', 'update_initiative', 'upsert_budget', 'upsert_cost',
  'delete_cost', 'upsert_campaign', 'update_renewal', 'update_deliverable', 'assign_tier', 'open_opportunity', 'todo_accept', 'todo_dismiss',
  'create_renewal_task', 'new_deal', 'close_deal',
]);
// Bookkeeping that follows a visitor's copy if there is one, never creates one, and never touches the shared data.
export const COPY_ONLY_WRITES: ReadonlySet<string> = new Set(['loop_mark', 'record_edit_snapshot']);
// Counters, budgets and caches that are the same for everyone.
export const SHARED_FNS: ReadonlySet<string> = new Set([
  'get_chat_cache', 'put_chat_cache', 'llm_reserve', 'llm_mark_exhausted', 'get_llm_usage', 'visitor_take', 'get_read_results',
  'put_read_result', 'get_rpc_deps',
]);
// Whole-dataset maintenance. Only the command-line scripts run these, directly against the database.
export const NEVER_FROM_APP: ReadonlySet<string> = new Set(['reset_demo_data', 'clear_all_data', 'record_import', 'seed_app_data']);

export const SESSION_COOKIE = 'sgc_sid';
// Set after a visitor's first edit; its value changes on every edit, so cached reads of the copy can be keyed by it.
export const COPY_COOKIE = 'sgc_copy';
export const SESSION_HOURS = 24;
export const validSid = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9-]{16,64}$/.test(v);
