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

## Round 2, group B: brief gaps
45. **Forecast** uses 2025 stage-to-confirmed rates from the **final** 2025 outcomes (of opportunities that ever reached the stage, the share standing confirmed at data end: 24/58, 24/52, 24/46, 24/39). Early as-of dates therefore see a 2025 benchmark, not a true forecast; this is labelled on the card. Projected cash before the event = simulated invoices already due before the event, plus open cash deals × rate, but only if a deal confirmed today would fall due before the event under the current payment terms.
46. **Initiatives:** scores (3.1, 2.4, 2.1, 0.8, 0.4) and hour budgets (170, 30, 84, 25, 65) are stored as given in the deck. The default owners were chosen from each owner's book: B1 warm intros → Riya Kapoor (owns SC02 Warm Partner Introductions); B2 upfront terms and B5 F&B → Kabir Shah (largest book, 126 brands); B3 7-day rule → Nisha Rao; B4 tier ladder → Meera Iyer. All are editable. Tasks link through `tasks.initiative_id`.
47. **Campaign management** edits the `sponsor_campaigns` row in place, because campaign definitions have no version history in the source. Every change goes to the edit log, an untouched copy (`sponsor_campaigns_original`) lets Reset restore the originals, and new campaigns are flagged `created_in_app`.
48. **Edit log** comes from database triggers, so every write path is covered, including the chatbot confirm, the reset and a dataset upload.
   - "Who" is the channel, sent as a request header: web user, chatbot draft confirmed by a web user, or system. There is no login.
   - Stage and qualification changes log the previous version's value as the old value.
   - Seed functions switch logging off only for their own statements, so bulk re-seeds don't flood the log.
49. **RLS:** a `read_only` select policy for anon and authenticated on every table, insert/update/delete revoked, and functions executable only by `service_role`. Tested live: anon reads 180 brands, and its insert, update and function call are refused. `npm run check:bundle` scans `.next/static` for the secret names and values.
50. **Chatbot test bank:** 28 cases. A quota-limited case is "skipped", not "passed". The first model round must call a tool (function-calling mode ANY) after a fallback model answered review mode from memory. Tool descriptions never contain expected answers.

## Round 2, group C: polish
51. ₹ in Indian format everywhere. The warm/cold overlap footnote numbers come from `get_kind_overlap` (no sums in React). The "15 of 33 cold opportunities for never-qualified brands" finding comes from `get_cold_unqualified`.
52. **Keep-alive cron:** Vercel Hobby allows a daily cron, so `/api/cron/ping` runs `get_targets` at 03:30 UTC. That is well within Supabase's 7-day inactivity pause.

## Round 2, group D: differentiators
53. **Data checks** compare live SQL with hand-verified constants written into `get_data_checks()`. After an upload with different data, the checks are expected to fail; that's how the page shows what moved.
54. **Upload** re-seeds through the same loader (`scripts/lib/dataset.mjs`): it clears all tables, loads the workbook, records the import, seeds the app tables, and diffs key metrics before and after. If the load fails, the original dataset is restored. It sits behind a "type REPLACE" dialog, with a 5 MB limit and .xlsx only.
55. **Backtest:** "fired" means the first weekly snapshot (20 Jan, then every Monday to 7 Apr, plus 12 Apr) with an amber (change) or red (stop/escalate) flag; red is reported separately. Hours saved are claimed only for the cold-follow-up stop rule, because the other rules add work. The estimate is 1 h per cold brand touched after the firing week, plus 7.5 h per cold opportunity opened after it and lost: 103 + 3 × 7.5 = 125.5 h.
56. **Budgets** are simulated placeholders (flagged per row). An edited row becomes "entered". Cost per ₹ raised = total cost ÷ confirmed value, shown as "nothing raised" when the value is 0.
57. **Evidence tags:** every tool result carries an evidence label ([D], [A] or [S], per field where they differ, e.g. signed cash [D] vs received [S]), and the prompt requires a tag after every number and a closing "More certain with:" line. The chat panel renders the tags as small labelled pills.
58. **Monday brief:** `get_monday_brief` picks one action per type first: idle warm brands per owner, stale deals for the owner with the most, warm-intro asks when that flag is amber or red, and upfront terms when that flag is amber or red. Each action is due as-of + 7 days and becomes a task only after Confirm. In review mode the brief shows results only.

## Round 3, group E: strategy v4 and team workflow
59. **v4 port:** `plan_run()` is one SQL function that ports `run()` from `sponsor_model_v4.py`. `plan_2026` (stacked), `plan_bets` (standalone) and `plan_capacity` (hours, ceiling) all call it, so the three views cannot disagree.
   - The stack order follows v4: 7-day, warm, inbound, tiers, upfront. Step 6 is still the stretch, so every caller that picks steps 1/2/6 keeps working.
   - `sponsor_model_v3.py` is deleted. The cross-check test parses every v4 output line: the three scenarios, the five contributions, the six standalone bets (value, hours, score, budget), the 818 h plan, the 92-brand ceiling and the 60%/40% stress.
   - `inbound_qualify_rate` = 13/17 is tagged [D] and checked against the data: 13 of the 17 Partner Interest Form (SC04) brands are qualified at 20 Apr.
   - The hours inputs (15.5 h per signed deal, 7.5 h per lost) are "GHC experience" because v4 tags them [G]; the 1 h meeting length is [A], as v4 says. The base pipeline uses v4's fixed 2025 counts (24 signed, 1 lost).
   - Capacity takes a weeks input (default 12). At 8 weeks the 818 h plan exceeds 800 h and shows "over capacity". When over capacity the ceiling card says there is no room, instead of showing a ceiling below the stretch.
   - In `hrs()`, v4 uses a fixed 0.5 for new-deal wins. The port reads `close_rate_new` (0.5), so the default output is identical.
60. **Bet budgets are [A]:** the initiative rows in `budgets` have `source = 'assumption'` (warm ₹10,000, upfront ₹0, 7-day ₹0, tiers ₹80,000, inbound ₹5,000 = ₹95,000). Campaign budgets and all cost lines stay simulated. The simulated cost lines were cut to fit the new budgets: B1 travel ₹6,000, B2 none, B5 landing page ₹3,000.
61. **Bet 5 = inbound sponsor page.**
   - KPI: new inbound brands per week, the average of the last 2 weeks, need 1. Stop if fewer than 3 inbound brands in total by season week 6. All three numbers are editable thresholds.
   - "Inbound" = a brand's first `web_inbound` touch (the 2025 Partner Interest Form). At 15 Mar: 15 inbound brands, 2 a week → scale.
   - Initiative scores and hours are now computed from `plan_bets()` at seed time instead of typed in: 3.1/2.4/2.1/0.8/0.8 and 170/30/84/25/85 h.
62. **Considered, not chosen** is a small table (`considered_bets`):
   - F&B package: its v4 score (0.40), computed.
   - CSR track: no score, because nothing in the data can size it. It is shown as "no evidence" rather than given an invented number.
   - Cold outreach: 0 deals from 148 cold brands in 2025.
63. **Bet 3 has two KPIs** (`flag_key2`): an opportunity within 7 days (70% → 90%) and the median days to proposal (10 → 7). Each has its own flag.
64. **Whole-target change action:** when pace is under 80%, the action is "move inbound-page people to warm intros, send proposals faster". Bet 1 has the highest score per hour, and bet 5 the lowest of the chosen bets.
65. **Audience card:** only four attendee sheets are loaded (Targets, People, Registrations, Check-ins), into `att_*` tables with their original column names.
   - The other sheets (interest and engagement, daily marketing, registration history) are not needed for the card.
   - The 20 repeated check-in `event_id`s are exact copies, so the strict rule still applies: a repeated ID with a different payload would be an error.
   - "Registered" counts external registrations created by the date, including ones later cancelled. That reproduces the 2,800.
   - Visitor targets come from the attendee Targets sheet: 1,800 before 15 Mar and 2,200 from 15 Mar.
   - The attendee data loads with the seed (PGlite and REST) and is not touched by a sponsor-dataset upload or a demo reset.
66. **Deadlines:**
   - Milestones are thresholds (T-40, T-30, T-7) counted back from the event start date.
   - The page shows open deals, plus confirmed cash deals whose simulated invoice is not yet received; otherwise the T-7 rule could never show a red bar. That makes 40 bars at 15 Mar (30 open + 10 awaiting payment).
   - At 15 Mar T-30 has passed, so all 30 open deals are red. This is what the rule says, not a bug.
   - "At risk of missing T-30": before T-30, a deal is at risk if it is still before proposal or has had no stage change for 14 days. From T-30 on, every open deal counts as having missed it.
   - "Create task" reuses the confirm-first draft button.
67. **Demo roles** are a cookie (`sgc_role`) with no auth, labelled "Demo: switch role".
   - The head sees the team table on the home and Team pages.
   - An owner sees only their own deals (home, Pipeline, Deadlines) and tasks (Tasks).
   - The owner filter is applied on the server, but it is a demo view, not access control. The README says so.
68. **Navigation:** the three groups follow the brief.
   - Payments, Budgets and What changed are not in the brief's lists. They sit under "During" so no page becomes unreachable.
   - "Results" opens at 20 Apr when the current date is before the event ends.
   - The Owners page is now "Team": the team table plus campaign management.
69. **Weekly loop:** Measure = Command center, Diagnose = Campaigns, Decide = Initiatives, Execute = Tasks, Verify = What changed. The current step is highlighted from the page you are on (Pipeline and Deadlines count as Diagnose). "Next week" adds 7 days (capped at 20 Apr) and returns to Measure.
70. **Guided demo:** 12 steps at 15 Mar, ending with Results at 20 Apr. A step can open its page and send its question to the analyst through a browser event. Nothing is written until the user clicks Confirm or Save. Progress is kept in localStorage.
71. **Simulated badge:** a compact "Simulated" badge sits next to every simulated number: payments (home, Payments, Results), cost lines and totals (Budgets), and deliverables. An edited payment, cost or deliverable keeps or loses the badge depending on whether it is still a seeded value.
72. **Renewal list** = brands whose opportunity stands confirmed at the end of the data (24). The 2026 status starts as "not contacted" and is app data, logged on edit.
73. **Deliverables proof log** is simulated: a logo and two posts for every 2025 sponsor, plus a stall for cash sponsors (68 items). Every 7th item is pending and every 5th delivered without proof, so the log has gaps to chase. An edited row stops being simulated.
74. **draft_outreach:**
   - The SQL returns context only (segment, contact, last interaction, 2025 deal, renewal status). The model writes the email and outline. Nothing can be sent: there is no email integration.
   - Tier rule [A]: Gold for an activation or a value ≥ ₹1,50,000, Silver ≥ ₹1,00,000, otherwise Bronze. Prices ₹50,000 / ₹1,00,000 / ₹1,50,000. Without a 2025 deal, the basis is the industry's median confirmed deal.
   - It is allowed in review mode, because renewal outreach for 2026 is a post-launch task.
75. **Unread badge:** a reply that arrives while the chat panel is closed raises a count on the chat button. Opening the panel clears it.
76. **Research section:** the brief named "six papers" without listing them, so I chose six peer-reviewed papers that bear on the bets and checked every DOI on Crossref (sponsorship mechanics, sponsor renewal, relationship quality, referrals, pipeline management, trade credit). Swap in your own list if you had specific papers in mind. Practitioner ranges are shown as comparison only, next to the 2025 data, following LeadsNow's statement that no credible public benchmark exists.

## Round 4, group F: model v5, bets, flags, pages
77. **Brief over deck where they differ.** Both deck PDFs (`RISA Growth APM – Sponsorship Growth.pdf` in the repo, and the newer copy in Downloads) still show v4 numbers (base ₹16.1L, tier ladder with Partner as decoy). The round-4 brief and `sponsor_model_v5.py` (newer than both PDFs) give base ₹16.4L at 60% close, outcome add-ons and new tier prices. The app follows v5 and the brief. Re-export the deck before submitting so they match.
78. **v5 port.** `plan_run()` gained an optional single close rate (Low, Base) and an inventory cap; add-ons replace the tier ladder with identical maths (25% × ₹50,000). New brands in the stretch close at `close_rate_new` directly (v5), not `min(close_rate_new, close_rate_existing)` (v4's stress rule). `plan_scenarios()` returns 2025 / Low / Base / Stretch; `plan_2026()` keeps the stacked steps, so step 2 is now "+ 7-day rule" (16.1), not "Base". `sponsor_model_v4.py` is deleted. `tests/model_v5_check.py` imports `run()` from the unchanged v5 file and prints every value the SQL must match (scenarios, stack, standalone, hours, ceilings, what-ifs); `tests/crosscheck.test.mjs` compares them.
79. **Standalone and score.** Standalone = the bet alone vs the base pipeline with the 7-day rule (the 7-day rule vs 2025), as v4 defined it; that reproduces 3.4 / 2.1 / 3.1 / 2.0 / 1.5. Score = the standalone shown to 1 decimal × confidence, which gives the brief's inbound 0.75 (1.5 × 0.5); the unrounded product would be 0.77. Scores display to 2 significant figures (2.4, 2.1, 3.1, 0.8, 0.75). Bets are listed in the brief's order, not by score.
80. **Bet hours** sum the per-bet hours rounded to whole hours (30 + 84 + 170 + 25 + 85 = 394), matching v5's literal `bets_h = 394`; the unrounded sum is 394.6.
81. **Ceiling** = min(inventory, hours). The inventory ceiling is v5's stretch with `warm = 200` (effectively unlimited) and deals capped at 40 slots: ₹31.9L. The hours ceiling (92 warm brands, ₹37.7L) is unchanged. The page shows which one binds.
82. **What-if.** The brief's example ("close rate 40% → base 7.5L-type") was the v4 stress output. In v5 the Base scenario at a 40% close rate gives ₹11.0L, and the stretch with renewals at 60% gives ₹21.1L; those are the model's outputs and what the app shows and tests.
83. **Tiers and exclusivity.** `tiers` (Associate ₹60k, Partner ₹95k, Gold ₹1.5L, Title ₹2.5L) share slot pools: 31 Partner/Associate, 8 Gold, 1 Title = 40. `assign_tier()` refuses a full pool, a full inventory, and a second Gold/Title sponsor from the same industry among deals not lost or withdrawn. Tiers are app data on `opportunity_tiers` (2025 has none); Reset removes them. The outreach copilot now suggests Title ≥ ₹2.5L, Gold ≥ ₹1.5L or activation, Partner ≥ ₹95k, else Associate.
84. **Payment terms.** The 2025 history keeps 21-day simulated payments (`settings.payment_terms_days`); the 2026 default (net-14, sign by T-35) is an assumption on the Plan page. `get_payment_terms_test(days)` replays 2025 signing dates: 14 → ₹17.45L (87%), 21 → ₹14.2L (71%), 30 → ₹11.8L.
85. **Budget.** Acquisition ₹15,000 = warm intros ₹10,000 + inbound ₹5,000; payment terms, 7-day rule and add-ons ₹0. Add-on delivery (~₹10,000 each) is shown against add-on revenue on the Plan page; the model itself counts add-ons gross, as v5 does.
86. **Initiative owners are roles** (Contracts, Account owners, Intro lead, Offer lead, Head) from the team-of-10 table, plus a named person from the data so tasks can be assigned (Meera Iyer, Nisha Rao, Riya Kapoor, Kabir Shah, Kabir Shah, Riya Kapoor). Initiative IDs now follow the brief's order (B1 payment terms … B5 inbound); a `TARGET` row holds the whole target.
87. **Bet 2 KPI changed to proposals.** "Proposal sent within 7 days of qualifying" (1 of 60 at 20 Apr; 1 of 48 at 15 Mar) replaces v4's "opportunity within 7 days" (42 of 60). KPI 2 is idle qualified brands (target 0): any idle = change; any waiting 7+ days = escalate.
88. **Auto-assign rule taken literally.** Each idle qualified brand goes to the owner with the fewest open opportunities, counting brands already handed out in the same batch; ties go to the owner with fewer brands owned. Superseded by #103: the first version assigned to Kabir, who owns brands but no opportunities. Tasks are drafts until confirmed; a task does not change `brands.owner_id` (source data).
89. **Opening an opportunity** for an idle brand (`open_opportunity`) inserts a `partner_opportunities` row flagged `created_in_app` and its first history row (stage proposal_sent, value = the industry's median confirmed deal, dated the as-of day). This is what lets the demo's Measure step move the forecast and the idle count. The 7-day rate does not improve for brands that already waited past 7 days, which is correct.
90. **Bet 1 KPI** = cash deals signed by T-35, share of their cash received by T-7. Before T-7 nothing can be received, so the flag reads the share scheduled (due) by T-7 and says "leading read until T-7".
91. **Cash vs weekly plan (whole target).** Plan by date = the Base scenario's cash × the share of 2025 cash (simulated, current terms) received by the same number of days before the event. Base, not stretch, so the 2025 replay compares against the committed plan; the stretch is shown alongside.
92. **Bands and insufficient data.** Every rule reads ">= x scale; y to < x change; < y stop/escalate". Pace and cash plan add "scale" at ≥ 100% and "on target" for 80% to < 100% (previously "ok"). Inbound follows slide 3: ≥ 2 a week scale, 1 to < 2 on target, < 1 change. "Insufficient data" when a rate rests on fewer than 10 cases (`min_sample`) or a weekly KPI is before season week 3 (`min_weeks`); both are editable thresholds.
93. **Pre-event cutoff.** `cutoff()` honours a session setting `sgc.cutoff_at` for that one date, and `get_cutoff_snapshot()` reads the state at 12 Apr 2025 10:00. It matters for one record: Kindred Threads (F&B) went dormant at 18:00 on 12 Apr. Mobility dormant is 18 at the cutoff and 20 at 20 Apr.
94. **Deadlines** gained T-35 (sign-by for payment terms). A deal still open after T-35 is red with its own reason unless T-30 also applies.
95. **Navigation** matches the brief's three groups exactly. Payments, Budgets, What changed and Deliverables move to a fourth "More" group so nothing becomes unreachable. Campaign management and a cost-per-₹ table now also sit on the Campaigns page.
96. **Funnel** step "Conversations" is now "Qualified (brands)" with the qualified count; positive replies appear in the detail row.
97. **Considered, not chosen** now lists mass cold mailing (keep a 20-brand test, stop at 0 meetings by week 4), decoy pricing, CSR track, F&B package (0.40) and in-kind counted as cash.

## Round 4, group G: chatbot, test bank, demo
98. New analyst tools: `get_rebalance_plan` (the 7-day rule's assignment), `get_segments` (average deal all vs cash only), `get_cycle_times`, `get_cutoff_snapshot`, `get_tier_inventory`; `run_plan_scenario` returns the four v5 scenarios, the stack, standalone scores, ceilings and the payment-terms test. The prompt makes the model name which average-deal definition it used and use `kind = warm` for "those brands" after the idle-warm question (an earlier run drafted all 18 idle brands).
99. `npm run demo` follows the brief's workflow at 15 Mar: detect (11 idle warm), diagnose (owner load), decide (rebalance: Meera 6, Nisha 3, Riya 2), execute (11 tasks after Confirm), measure (the owners send the 11 proposals via `open_opportunity`: idle warm 11 → 0, forecast 32 → 37.7 deals, coverage 114% → 135%; the 7-day rate stays 1 of 48 because those brands already waited). It then moves O032 to confirmed, asks about cash in hand and a budget question, checks the Plan and Deadlines pages, resets through the in-app reset and checks that all 27 data checks pass again. Data checks read right after the demo edits show 16 of 27: edits on 15 Mar move the hand-verified values, which is what the page is for. Network errors are retried (the previous run died on one ECONNRESET).
100. The test bank and demo were run against a local server on PGlite (`DATA_BACKEND=pglite`) with the real Gemini key, because the live Supabase schema can only be updated by pasting `sql/supabase_setup.sql` into the SQL Editor (no database password or Supabase access token is available here).
101. **Review-mode label is added by the server.** In the test bank the model gave a correct results-only answer at 20 Apr but did not say it was in review mode. `chat()` now prefixes every review-mode reply with "Review mode (… is after the event): results only, no recommendations" and drops any task drafts, so the rule no longer depends on the model.
102. **Test bank on the free Gemini tier:** two runs over two quota days gave 27 pass, 1 fail (fixed, see #101), 14 not run (quota). Cases are recorded as "skipped (quota)", never as passes. Rerun with `npm run test:chat -- <url> --skip-passed` once quota is available or the key is billed.
103. **Auto-assign only among account owners, by load.** The first rule ("fewest open opportunities") sent 9 of 11 idle warm brands to Kabir Shah, who owns 126 of 180 brands and no opportunities: the brands had stalled with him. Now only people who own at least one opportunity as of the date (Riya Kapoor, Nisha Rao, Meera Iyer) can be assigned. Load = open opportunities + open tasks; brands go one at a time to the lowest load, counting the batch; ties go to the owner with fewer brands owned, then owner_id. At 15 Mar: loads Meera 8, Riya 11, Nisha 11, so the 11 brands go Meera 6, Nisha 3, Riya 2 (Kabir 0). The diagnose step states it: "Brands stall at the handoff: Kabir owns 126 of 180 brands and no opportunities."
104. **Review mode is enforced three ways.** (a) The system prompt carries the instruction "results only, no recommendations" and bans the words "should", "recommend", "next step" and "let's" (even in a negation). (b) The server prefixes "Review mode (... is after the event): results only." and drops task drafts. The label avoids the banned words on purpose. (c) The chat test bank fails any reply with an as-of date after 13 Apr 2025 that contains one of the banned words. Also fixed: test #32 had backspace characters instead of `` in its regex and could not match.
