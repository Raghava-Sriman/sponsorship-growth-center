import 'server-only';
import { rpc, type RpcName, type Scope } from './db';

// After a write returns, refill the read-cache entries the next page load needs (the write has already answered the user).
// The user's own refresh joins any call still in flight, because rpc() shares one promise per cache key. Entries whose tables did not change
// are already cached, so only the affected calls actually run. Errors are ignored: a missed prewarm only means the page computes it itself.
export async function prewarm(asOf: string, scope: Scope): Promise<void> {
  const D = { as_of: asOf };
  const batch1: [RpcName, Record<string, unknown>][] = [
    ['get_targets', D], ['get_funnel', D], ['get_cash_position', D], ['get_decision_flags', D], ['get_target_trend', { p_to: asOf, step_days: 7 }],
    ['get_funnel', { as_of: asOf, p_kind: 'warm' }], ['get_funnel', { as_of: asOf, p_kind: 'cold' }], ['get_idle_qualified_summary', D], ['get_pace', D],
    ['get_forecast', D], ['get_headline', D], ['get_forecast_stages', D], ['get_kind_overlap', D], ['get_cash_pace', D],
  ];
  const batch2: [RpcName, Record<string, unknown>][] = [
    ['get_rule_actions', D], ['get_team', D], ['get_top_actions', { as_of: asOf, p_owner_id: null }], ['get_team_completion', D], ['get_audience', D],
    ['opportunities_asof', D], ['get_forecast_deals', D], ['list_payments', D], ['list_tasks', D],
  ];
  for (const b of [batch1, batch2]) await Promise.allSettled(b.map(([fn, args]) => rpc(fn, args, { sid: scope.sid ?? undefined, copy: scope.copy })));
}
