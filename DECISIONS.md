# Decisions log

Judgment calls made while building, with the reason for each. Corrections from the brief override CLAUDE.md.

## Data and dates
1. **Dates stay in 2025.** The dataset is CampusFest 2025 history (15 Jan – 20 Apr 2025, event 12–13 Apr 2025). The UI labels it "CampusFest 2025 (history)"; the default as-of date is 20 Apr 2025 (`event.history_end`). The 2026 numbers appear only on the Plan page.
2. **"As of D" = end of D in IST.** Implemented as `< (D+1) 00:00 +05:30` (`cutoff()`), which equals `<= D 23:59:59.999 IST`.
3. **Blank rows are rows with an empty stable ID.** Each sheet's ID column(s) decide this; for Read me and Field guide the composite (topic, description) / (source_table, field) is used.
4. **Duplicates:** deduplicated on the stable ID. The loader fails loudly if a repeated ID has a different payload (none do). Result: 953→950 interactions, 434→433 qualification rows, 230→228 opportunity history rows.
5. **History tie-break:** latest version = max `effective_at`, then max `history_id`. App-inserted rows use `OHX…` / `BQX…` IDs, which sort after dataset IDs.
6. **Two extra columns on history tables** (`recorded_by`, `recorded_at`) so app edits are distinguishable. Original column names are untouched.

## Metric definitions
7. **Warm vs cold is derived from the channel**, not a hard-coded campaign list: `introduction` and `web_inbound` are warm; `email` and `linkedin` are cold. This gives SC02/SC04/SC05 warm and SC01/SC03/SC06 cold.
8. **Campaign attribution by record:** interactions use the interaction's campaign; qualified brands use the campaign on the latest qualification version; opportunities use the originating campaign. Brands touched by both warm and cold campaigns appear in both (warm 44 + cold 141 > 180 prospects).
9. **Touch number** = order of `outreach_sent` events to the same contact (across campaigns), by `occurred_at` then `interaction_id`. Replies join through `origin_interaction_id`. Follow-up = touch ≥ 2 → 166 sends, 6 replies, 0 positive.
10. **Idle qualified brand** = latest qualification `qualified` and no opportunity for the brand by the date (any stage).
11. **"Qualified with opp" rate** on the Campaigns page is brand-level (qualified brands with an opportunity ÷ qualified brands). Dividing opportunities by qualified brands gave values over 100% because opportunities and qualifications can carry different campaigns, and a brand can have two opportunities.
12. **7-day proposal rule:** the cohort is currently-qualified brands whose first `qualified` version is at least 7 days before the as-of cutoff. Success = a `proposal_sent` version for any of the brand's opportunities within 7 days after first qualification. Result as of 20 Apr: 1 of 60. Proposals take a median of 10 days, and 18 brands never got one. That is a real finding, not a bug (checked the raw gaps: 9–12 days).
13. **Warm intake per week:** a brand counts in the week of its first root touch in a warm campaign; the flag uses the two 7-day windows ending on the as-of date.
14. **Projection close rates** are per (warm/cold, stage), from deals already closed (confirmed / lost / withdrawn) that reached the stage. If a kind has no closed deals, it falls back to the all-deals rate. All 26 open deals are cold, and cold deals have closed 0 of 7, so the expected value is about zero. The rates are shown.
15. **Stale** = open stage and `as_of − IST date of last change ≥ 14 days`.

## Decision flags
16. Thresholds come from **slide 3 of the deck** (`RISA Growth APM – Sponsorship Growth.pdf`), merged with CLAUDE.md. The cash rule uses slide 3's bands (≥85% scale, 70–85% change, <70% stop → push advance payment). The 70% boundary matches CLAUDE.md. It is checked at T−30 (13 Mar 2025), or at the as-of date if that is earlier.
17. Activation bundles and the CSR track are 2026 bets with no 2025 data. They appear as "no data" rows instead of being hidden.
18. **Campaign flag:** cold campaign with ≥30 follow-up sends and 0 positive → stop. Cold campaign with 0 confirmed → change. Converting campaign with idle qualified brands → change ("send proposals before adding volume"). Converting with none idle → scale.

## Payments (simulated)
19. Seeded exactly per CLAUDE.md. "Confirmation date" = the first `partner_confirmed` version. "Confirmed 30+ days before the event" = first confirmation ≤ event start − 30 days (13 Mar 2025 10:00 IST). Received payments are stamped 12:00 IST on the due date. Result: 20 invoices, Rs 20,00,000 invoiced, Rs 11,80,000 received before the event.
20. Confirming a cash deal in the app auto-creates an unpaid simulated invoice (invoice date = effective date). Without this, a newly confirmed cash deal would have no invoice.

## Edits
21. Stage and qualification edits insert a history row effective at **the end of the selected as-of day (23:59 IST)**, not at wall-clock `now()`. Because the app replays 2025, a 2026 timestamp would be invisible on the default 20 Apr 2025 view. Earlier dates stay unchanged (tested).
22. **Back-dated edits are rejected**: an `effective_at` earlier than the entity's latest version raises an error. Inserting into the middle of history would silently rewrite later snapshots.
23. **Overdue tasks** are judged against the as-of date (default 20 Apr 2025), for the same replay reason.

## 2026 plan
24. `plan_2026()` is a direct SQL port of `run()` in `sponsor_model_2026.py`, including the constant 25 (existing opportunities), stored as assumption `existing_opportunities` (dataset). Intermediate bets (warm-intro engine, CSR, bundles) are shown as in the script. Tests check every scenario against the Python output, plus the 30% sensitivity case (base 15.2).
25. Source tags: dataset = 2025 counts (44, 36/44, 25/36, 25, 24/25, 1/25, 20/24, Rs 1,00,000); GHC experience = 0.70 pre-fest collection; assumption = 59 warm brands, 0.90 qualified→opp, 0.50 close rate for new brands, bundles (25% × Rs 50,000), +3 CSR deals, 0.85 stretch collection.

## Architecture
26. **Every metric is a SQL function** (`sql/02_metrics.sql`). The UI and the chatbot call them through one allow-listed `rpc()` (`lib/server/db.ts`). React only formats values (Indian number format, lakh, percent).
27. **Server-side data access only.** The browser never talks to Supabase. Server routes use the service-role key. On Supabase, RLS is enabled with no policies, and functions are executable only by `service_role` (`sql/04_security.sql`).
28. **PGlite backend** (`DATA_BACKEND=pglite`) runs the same SQL in an in-memory Postgres seeded from the xlsx. It powers the offline test suite and lets testers run the app without a Supabase project. Type parsers make its output match PostgREST.
29. **No login.** This is a single-team demo app, and anyone with the URL can edit tasks, payments and stages. Listed as a limitation.

## Chatbot
30. **Model:** `gemini-3.8-flash`, the newest non-preview Flash model in the API's model list on 27 Nov 2026 (override with `GEMINI_MODEL`).
31. Extra tools beyond the CLAUDE.md list: `get_owner_workload`, `get_decision_flags`, `get_lost_deal_pricing`, `list_opportunities`, `list_activations`, `get_plan_2026`. They let it answer "which owners should take those brands?" and pricing questions from data.
32. Conversation history (the full Gemini `contents`, including tool calls and thought signatures) is kept by the client and sent back on each turn. After the user confirms a draft, the next message carries an app note, so the model knows the tasks now exist.
33. `propose_tasks` validates owner IDs against `list_owners()` and defaults the due date to as-of + 7 days. It returns `DRAFT_NOT_SAVED` and never writes.

## Supabase connection and model availability (added during deploy)
34. **No database password was available**, so the schema is applied by pasting `sql/supabase_setup.sql` (generated from `sql/01–04`) into the Supabase SQL Editor. Data is loaded over the API with the secret key (`npm run seed:rest`). `npm run seed` still works when a `SUPABASE_DB_URL` is provided.
35. **Grants:** newer Supabase projects don't auto-grant table privileges, so `04_security.sql` grants table, sequence and function access to `service_role` only. The browser keys (anon/publishable) get nothing.
36. **Seed functions use `delete … where true`**: Supabase's safe-update guard rejects unqualified DELETEs made over the API.
37. **Supabase quickstart helpers** (`utils/supabase/*`, `middleware.ts`) were added on request. They accept `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or the existing `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The example `todos` page was not copied, because it would replace the Overview. App data still goes through the server-only secret key, because RLS blocks the browser key.
38. **Gemini free tier = 20 requests per day per model**, and models were often overloaded (503) on 27 Nov 2026. The chat uses `gemini-3.8-flash` first, then falls back through `gemini-flash-latest`, `gemini-3.7-flash`, `gemini-flash-lite-latest`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite` and `gemini-3.5-flash`. Each call has a 45 s timeout. Models whose daily quota is spent are skipped for an hour. Before any tool call in a turn, it switches models freely. Mid-turn, it retries the same model first, then switches and replaces that turn's thought signatures with Google's documented placeholder. The model that answered is returned with each reply.

## Round 2, group A: credibility fixes
39. **Default as-of date is 15 Mar 2025** (`settings.default_as_of`), the revised plan's start: 17 of 28 confirmed, 55 of 55 qualified, 30 open, 28 days to the event. Dates after 13 Apr 2025 (`settings.review_after`) are **review mode**: a banner shows the final result (24/28, ₹14.4L never closed), flags say "Review mode: results only", the Monday brief has no actions, and the chatbot's `propose_tasks` refuses.
40. **Plan = exact port of `sponsor_model_v3.py`** (`plan_2026(p_overrides)`). `sponsor_model_2026.py` was removed. The close-rate input is the assumption `close_rate_existing`. As in v3's sensitivity run, new brands close at `min(close_rate_new, close_rate_existing)`, so 0.60 gives base ₹10.8L and stretch ₹20.4L. `p_overrides` runs what-ifs without saving (Plan page box, chatbot `run_plan_scenario`).
41. **Payments (simulated), new rule:** invoice on confirmation, due after `settings.payment_terms_days` (21), received in full on the due date at 12:00 IST. "Before the event" means received by 12 Apr 10:00, which gives ₹14.2L of ₹20.0L. Changing the terms re-derives every simulated invoice. Deals confirmed in the app follow the same rule.
42. **Slide-3 flags, every threshold an editable row (`flag_thresholds`):**
   - *Pace* = deals first confirmed by the same number of days before the event in 2025 × 28/25. Dataset rows only, so it is a fixed benchmark: 8 by T-45, 18 by T-30.
   - *Upfront terms:* before T-7 the share is the cash **scheduled** (due) before T-7; from T-7 on, it is the cash **received**. The text always shows received so far vs plan and due before the event side by side.
   - *7-day rule (a):* cohort = currently qualified brands first qualified ≥ 7 days before the date; success = an opportunity created within 7 days. "Escalate" needs < 70% on the date and 7 days earlier.
   - *F&B:* the 2025 replay counts F&B brands that were ever engaged and are now qualified (8 of 26 at 15 Mar). The text names the 2026 pool of 16.
   - "By week N" counts season weeks from 15 Jan 2025.
43. **Chatbot reliability:**
   - Models come from the live `models` list, cached for 1 h: newest stable Flash → `gemini-flash-latest` → older Flash → Flash-Lite.
   - Quota exhaustion or model failure returns a plain message (`status: quota | model_error`), never a blank reply.
   - Identical SQL calls within a request share one run.
   - Tool calls in a round run in parallel.
   - `diagnose_partnership_gap` bundles the gap, pace, warm/cold, idle, 7-day, follow-up, workload and flags into one call.
44. **₹ everywhere** in Indian format (₹11,80,000 / ₹11.8L), in the UI, SQL text and chatbot prompt.
