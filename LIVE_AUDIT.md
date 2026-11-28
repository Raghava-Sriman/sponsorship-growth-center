# LIVE_AUDIT (production, 29 Nov 2026)

Production: https://sponsorship-growth-center.vercel.app. The Supabase MCP project URL (`hnpuhrhblbfgmqglxabv`) matches `NEXT_PUBLIC_SUPABASE_URL`.

"Before" = production at the start of the session (commit 8bfb971). "After" = production after this session's deploy (commit 4609236 and the SQL migration), checked by the commands in the last column.

| Item | Before | After | How it was checked |
|---|---|---|---|
| a) Campaigns finding vs table on 15 Mar | **Fixed** (already): "Cold campaigns had 1 confirmed deal on 15 Mar 2025: Cobalt Learning (Brand Leader LinkedIn, Rs 80,000)" | **Fixed**, and the date behaviour is kept: 20 Mar reads "0 confirmed deals on 20 Mar 2025 (0 kept); Cobalt Learning signed and then withdrew" | fetched `/campaigns?asof=2025-03-15` and `?asof=2025-03-20`; tests "date-correct findings", "findings sweep" |
| b) Warm forecast probabilities about 99% at every stage | **Still broken**: warm deals showed 0.9048 at prospecting, contacted, proposal and negotiating (no stage factor) | **Fixed**: warm 0.543 / 0.633 / 0.769 / 0.860, cold 0.24 / 0.28 / 0.34 / 0.38 (prospecting, contacted, proposal, negotiating) | `get_forecast_deals('2025-03-15')` on production; tests "no prospecting deal above 0.65", "negotiating above prospecting", PRD fixture |
| c) Rules differ from the deck ("under 60%", "back to in-kind", "3 by week 6", "10 proposals / 3 weeks") | **Fixed** in the app and SQL; grep of app, components, lib, data, sql, README found none | **Fixed**, and the check now covers `data/` and `README.md` too | test "old rule wording never returns" and "no leftover wording" |
| d) 2026 bets judged on 2025 data without saying so | **Fixed** (12 "2025 backtest" labels) but verdicts could still read bare in the flags table | **Fixed**: every bet flag on the Command Center reads "2025 backtest: <signal>. A 2026 pilot is needed to confirm." | fetched the Command Center on 15 Mar |
| e) Payments always arrive on the due date | By design for the 2025 replay, but no scenario controls and no partial receipts | **Fixed**: ledger (partial, late, TDS, refunds, verification), per-invoice quick updates, and a payment scenario what-if (97% on time [A]) that never overwrites saved defaults. The replay default stays "paid on the due date" so the deck's modelled 2025 figure holds | tests E12, E14, E22, E34, E35; page `/payments` |
| f) Workload ignores brand ownership | Team table did not show hours or handoffs; Prem looked idle | **Fixed**: Prem shows 126 brands, 8 handoffs waiting, 8.0 of 10 h, "near capacity (mostly handoffs)" | `get_team('2025-03-15')`; test "workload counts brand ownership" |

Not claimed fixed: the brief expected Prem to read "overloaded". With 1 h per handoff the arithmetic gives 8.0 h of 10 h, so the label says "near capacity" (DECISIONS 149).
