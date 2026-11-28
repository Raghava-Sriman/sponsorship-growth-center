# LIVE_AUDIT (production, 29 Nov 2026, before this session's changes)

Production: https://sponsorship-growth-center.vercel.app. Supabase MCP project URL matches `NEXT_PUBLIC_SUPABASE_URL` (hnpuhrhblbfgmqglxabv).

| Item | Finding on production before | Status before | Status after |
|---|---|---|---|
| a) Campaigns finding vs table at 15 Mar | "Cold campaigns had 1 confirmed deal on 15 Mar 2025: Cobalt Learning (Brand Leader LinkedIn, Rs 80,000)" | fixed (previous session) | see end of file |
| b) Warm forecast probabilities ~99% at every stage | Warm deals show p(close) 0.9048 at prospecting, contacted, proposal and negotiating: no stage factor in the engine | STILL BROKEN | see end of file |
| c) Rules wording differs from deck | grep of app, components, lib, data, sql, README finds none of the old strings; forbidden-wording test exists | fixed | see end of file |
| d) 2026 bets judged on 2025 data without saying so | 12 "2025 backtest" labels on /initiatives | fixed | see end of file |
| e) Payments always arrive on the due date | Seed still sets received_at = due_date; no per-invoice scenario controls beyond quick updates | by design for the 2025 replay default; scenario controls missing | see end of file |
| f) Workload ignores brand ownership | Prem (T02) owns 126 of 180 brands; hours model must count handoffs | to verify in `get_team` | see end of file |
