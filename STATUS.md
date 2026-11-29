# STATUS (round 4 brief)

Every item in sections 1–8 of the round-4 brief, with evidence (file, function or test name).
Legend: **done** / **pending (needs you)**. The audit taken before any change is in git (`277e7f8`).

Test names below are from `tests/metrics.test.mjs` unless stated. `npm test`: 181 / 181 pass. Data checks page: 27 / 27 pass (production).

## SYNC PASSES (29 Nov 2026): status

| Item | Status | Evidence |
|---|---|---|
| Deck sync: bet 3, 4, 5 wording, inbound stop action, payment-terms policy test (100% due; 87% flat net-14; 71% at 21 days) | done | DECISIONS 160; test "payment policy"; Plan page |
| Second Gemini key as a fallback: chain key 1 -> key 2 -> OpenRouter -> Groq -> data-only; per-alias budgets; footer shows the key | done | README "Chatbot on free tiers"; `tests/llm.test.mjs`, `tests/metrics.test.mjs` (alias budgets), `scripts/chat-mock-test.mjs` (5 chain checks) |
| Gemini key 2 validation | partly | models-list 200 (65 models); the one live call timed out on both models, so generation is not confirmed; own quota vs shared project unknown (README, `/proof`, DECISIONS 161) |
| Plan funnel = deck slide 1 with a Low column (proposals 25 / 32 / 49 / 49, signed 24 / 12 / 28 / 36) and the formulas | done | Plan page `plan-funnel`, `funnel-formulas` |
| Cash definition (deck wording) on home, Collections, Plan, Results, About, README, Copilot prompt; north star gross = receipts + TDS - refunds; TDS its own line | done | `CASH_DEFINITION` in `lib/format.ts`; test "unverified receipts ... gross" |
| Payment terms: 85% received is the plan although 100% falls due | done | Plan page, bet 1 mechanism, README |
| Bet 5 named "Inbound data room" everywhere | done | `grep` clean; tests updated |
| Repository cleanup (working logs removed, old deck versions untracked, secrets absent from history) | done | see FINAL_REPORT |

## FINISH RUN (29 Nov 2026): status

| # | Item | Status | Evidence / reason |
|---|---|---|---|
| 1 | Post-write speed | done, target partly met | per-table cache keys (`get_rpc_deps`, `table_versions`), shared cache (`read_results`), 2 DB calls at a time, streamed home; measured table in README "Speed"; payment, task and stage writes under 3 s first load; a settings write once 6.1 s |
| 1b | Tour on production, once | **not completed** | stalled after 4 reported steps (~2 h), stopped; passes 23 / 23 on a local production build |
| 2 | Copilot after edits | done | `explain_edit`, `get_cash_target`, prompt rule 6b; 5 mocked post-edit tests pass; one live call (OpenRouter) passes |
| 3 | PRD cases needing wording | done | 9 mocked + E23 implemented (setting, tool, SQL test); counted separately on `/proof` |
| 4a | Persona "add a new deal" | done | persona test 11 / 11 on production |
| 4b | Editable hours per handoff | done | assumption `handoff_hours` [A] on the Plan page; label near / over capacity; test |
| 4c | Drop `_migration_chunks` | done | dropped by migration `drop_empty_migration_staging_table` |
| 5 | Final checks and ship | done, see README "Tests and results" | npm test 239 / 239; rpc 3 / 3; page check 88 / 88; persona 11 / 11; deck numbers re-checked; production reset to the clean state |

## FINAL BUILD (29 Nov 2026, overnight run): status of every section

Legend: **done** / **partial** / **deferred** (with reason). Evidence names a file or test. `npm test` includes `tests/final.test.mjs` and `tests/evals.test.mjs`.

| # | Section | Status | Evidence / reason |
|---|---|---|---|
| 0 | Catch up and audit live | done | `LIVE_AUDIT.md` |
| 1 | SponsorOS brand | done | `components/Logo.tsx`, `app/icon.svg`, nav, page titles, README, DEMO.md |
| 2 | Display names | done | `lib/names.ts`, `team_display_names`, tests "display names" |
| 3a | Date-correct findings and sweep | done (earlier pass) | tests "findings sweep" |
| 3b | PRD metric dictionary | partial | current vs ever-reached, brands vs deals, cutoffs and "unknown / not applicable" are in place and tested (E31, E32); money stays in exact decimal rupees, not integer paise (DECISIONS 146) |
| 3c | One rules table from slide 3, incl. renewal check | done | `decision_rules` (7 rows), tests "one rules table", "no leftover wording" (now also data files and README) |
| 3d | Backtest labelling | done | `BacktestFlag`; Experiments page pill |
| 4 | Forecast a sales head would believe | done | `get_forecast_deals`, `forecast_cash_formula`; tests: prospecting <= 0.65, negotiating > prospecting, same chance everywhere, PRD fixture 3.60L then 3.75L, backtest 24.6 vs 24 |
| 5 | Collections: cash first | done | home cards, `payment_receipts`, ledger panel, scenario what-if with Save as default, campaign economics; tests E12, E14, E22, E34, E35, TDS, verification |
| 6 | Population drill-downs | done | `/populations`, `get_population`, test "55 / 18 / 12 / 1 of 48 / 33 of 48" |
| 7 | Workload, assignment, actions | done | `get_team` (handoffs, hours, load label), `get_rule_actions`, `RuleActions`, `get_top_actions` (existing) |
| 8 | Pipeline usability | done; Kanban deferred (P1, time) | `components/DealTable.tsx` |
| 9 | Copilot proof | done | "How I got this", `/proof`, `tests/evals.test.mjs`, mocked checks 11/11, 3 live calls recorded |
| 10a | Realism audit | done | `AUDIT.md` |
| 10b | Evidence audit | done | About "How the numbers are made" (`/about#numbers`), consistency tests |
| 10c | Persona tests | done | `USABILITY.md`, `tests/results/persona-test.json` (10 of 10 automated pass; "add a new deal" not automated) |
| 10d | Hygiene | partial | friendly 404 and error pages, one vocabulary, friendly history error; not re-measured tonight: contrast, 390 px layout (the app has no task delete, so no undo) |
| 11 | Tour, demo, docs, ship | done, with one caveat | tour journeys renamed; `DEMO.md`; README; production deployed and reset. The guided-tour test passes **23 / 23 locally on the production build** (in-memory seeded data, mocked chat, 0 AI calls: `tests/results/tour-test.json`); against production it passed head steps 1-8 and 10 but timed out on cold pages after writes (the free database is slower than before, DECISIONS and README Speed), so it is not claimed as passed on production. The persona test covers the same writes on production and passed |

Carried over from the previous handoff: item 1 (97% vs 85%) settled (DECISIONS 143); item 2 (stored-answer tests) done; item 3 (stale README numbers) done; item 4 (drop `_migration_chunks`) see FINAL_REPORT; item 5 (quality pass) done above.

## HANDOFF (earlier, 29 Nov 2026; superseded by the table above)

**Done and on production:** the consistency pass (table above), plus a cache fix:
- The chat answer cache key now includes a **logic version**, a hash of `sql/supabase_migrate.sql` written to `lib/server/logic-version.json` by `scripts/build-migrate-sql.mjs`. After a SQL change, no answer computed by the old functions is served. Old permanent `chat_cache` rows on production simply never match again.
- The stored-answers marker is now `stored-answers-v2:<logic version>`.
- `data/stored_answers.json` tool results were refreshed with `node scripts/refresh-stored-answers.mjs` (mock server, 0 AI calls). The "Why are we behind" payload had the old verdict words; the reply texts were unchanged and checked.

**Open items, in order:**
1. **Decide 97% vs 85% for on-time payment.**
   - The deck-sync brief said "On-time assumption 97% [A]". The flags table, the README table and the test now show the rules-table band, 85%.
   - The Initiatives seed (`sql/03_app.sql`, B1 `need2`) still says `97% [A]`.
   - Make all three agree: keep 85% as the band and show 97% only as the plan assumption, or switch the band back to 97%.
2. **Add tests for the stored answers.**
   - `data/stored_answers.json` `logic_version` must equal `lib/server/logic-version.json`.
   - The logic version must equal the hash of the current bundle.
   - Extend the forbidden-wording test to `data/` and README.md.
3. **Remove stale README numbers.** Lines ~124, ~379 and ~412 still quote 27.3 / 32.8 / "27 of 28"; they should be 26.9 / 32.2. Re-check the limitation "close rates come from the final 2025 outcomes": the engine has no look-ahead now.
4. **Drop the empty `_migration_chunks` table** on production (MCP `execute_sql`: `drop table public._migration_chunks;`). It is empty and revoked from anon/authenticated.
5. **Run the FINAL QUALITY PASS** (not started). Steps:
   - AUDIT.md.
   - Evidence tooltips and an About "How the numbers are made" section.
   - A cross-page consistency test at 1 Mar, 15 Mar, 12 Apr 10:00 (`get_cutoff_snapshot`) and 20 Apr.
   - Hygiene fixes.
   - USABILITY.md persona tasks in a headless browser with the **mocked** analyst (reuse the Fetch interception in `scripts/tour-test.mjs`). Personas: Sagar = Sponsorship head, Russel = account owner (Meera Iyer), Prem = brand owner (Kabir Shah). Use persona names only in tests, tour narration, DEMO.md and README.
   - DEMO.md.
   - Ship and reset.

**How to ship a SQL change:**
1. `node scripts/build-migrate-sql.mjs && node scripts/build-setup-sql.mjs` (this also updates the logic version).
2. `node scripts/refresh-stored-answers.mjs`.
3. `npm test`.
4. Create `_migration_chunks(n int primary key, body text)` and grant it to service_role. Then run `node scripts/_stage.mjs` and execute it via MCP: `do $m$ declare b text; begin select body into b from _migration_chunks where n=1; execute b; end $m$;`.
5. Reset through the service key: `rpc('reset_demo_data')`.
6. Push, then run `npm run test:rpc:live` and `npm run check:pages -- <prod>`.

## Consistency pass (latest)

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Date-correct findings + sweep test | done | `get_findings`; tests "date-correct findings", "findings sweep" (5 dates) |
| 2 | One forecast engine | done | `get_forecast_deals` feeds home, Pipeline ("Chance by event"), Plan and the chat tools; test "forecast engine"; mocked chat check "same deal, same chance" |
| 3 | One rules table (deck slide 3) + forbidden wording | done | `decision_rules`, `rule_bands`, `rule_action`; tests "one rules table", "no leftover wording" |
| 4 | Cash-first command center; 2025 replay / 2026 plan switch; "2025 backtest" labels | done | `app/page.tsx`, `components/Nav.tsx` |
| 5 | Top actions with reasoning | done | `get_top_actions`; Monday brief reads it |
| 6 | Payment controls | done | Payments page quick update; tests "payment controls move the north star and the forecast" (4) |
| 7 | Workload hours vs 10 h/week; assignment continuity | done | `get_team.est_hours_week`, `get_rebalance_plan` |
| 8 | Mocked chatbot checks + edit test | done: mocked 8/8 (0 AI calls); edit test 6/6 on production (Q1 stored answer 17 of 28, confirm O032, Q2 live 18 of 28 via Groq gpt-oss-120b, home page 18, repeat = cache hit, reset) | `scripts/chat-mock-test.mjs`, `scripts/edit-test.mjs`, `tests/results/chat-mock.json`, `tests/results/edit-test.json` |
| 9 | Ship | done: migrated via the staging table, pushed, deployed; test:rpc:live 3/3, check:pages 80/80; production reset (data version 0) | DECISIONS 133–140, README |

Live AI calls this session: 2 of 2 allowed. (1) Gemini Live test, failed at TEXT modality (closing pass, removed). (2) Edit test Q2, answered by Groq. Budget used up: everything from here on must use the mocked analyst.

## Owner's requirements (final completion pass)

Legend: **done** / **partial** / **deferred** (with reason) / **pending (needs you)**. Audit taken before building: items 3, 4 (strategy flag), 6 (top 3 actions), 7 (copy / follow-up task), 9 (About page) and the edit-propagation test were partial or missing; they are built below.

### B. Requirements
| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | The user is the sponsorship team; pages answer where we are vs target, ahead or behind, why, what next | done for the decision pages; reference pages (Data checks, Edit log, Deliverables, About) carry no target logic by design | Command center, Campaigns, Pipeline, Initiatives, Deadlines, Brief, Results (target vs actual, flags with action text); analyst panel on every page |
| 2 | Past / present / future views, one line on the decision each supports | done | `ViewStrip` in `components/Nav.tsx` (phase + "Decision this view supports" under the nav on every page); nav groups Pre-launch / During / Post-launch |
| 3 | Manager view: head sees each person's brands, open deals, tasks, overdue, deals at risk of T-30, team totals vs plan; owners see only their own work | done (built this pass: totals row, confirmed and red columns, team vs plan line) | `TeamTable` / `MyWork` (`components/team.tsx`), `get_team`, role cookie (`lib/server/role.ts`) |
| 4 | Deadlines: Gantt bar per open sponsor with T-40, T-35, T-30, T-7; red when behind; alerts with Create task (confirm first); strategy flag linked to the initiative's Change/Stop | done (strategy flag built this pass) | `app/deadlines/page.tsx`, `get_deadlines`, `get_deadline_strategy` (change at 30% red, stop at 50%, 3+ deals; B1 / B2 / whole target by dominant reason); tests "deadline strategy flag" |
| 5 | Edits update analytics everywhere; test edits one opportunity and checks funnel, forecast, cash, flags, deadlines, chatbot | done | test "edits update analytics everywhere" (funnel, targets, forecast, cash, flags, initiatives, deadlines, earlier date unchanged, reset); demo step 6 asks the analyst after the edit (it answers 18 of 28) |
| 6 | Home: 4 KPI cards, north star, loop stepper, top 3 actions for date and role; one click to any action | done (top 3 built this pass) | `app/page.tsx` (`TopActions`: head sees the team's, owner only their own; Open → and Create task with a confirm draft), `WeeklyLoop` |
| 7 | Personalised outreach: segment, suggested tier, last interaction, renewal status; [A] tags; never sends; Copy + Create follow-up task | done (buttons built this pass) | `draft_outreach` tool (`get_outreach_context`), Copy and Create follow-up task on outreach replies in `components/ChatPanel.tsx`; chat case 29 |
| 8 | Chatbot: app data only, evidence vs assumption tags, names bottlenecks, says when data is missing, unread badge | done | system prompt rules; chat cases 5, 6, 16, 17 (cannot answer), 1 and 22 (bottlenecks, priorities); `ChatPanel` unread badge |
| 9 | Future scope in the README and on an About page, not built | done | README "Future scope (NOT built)", `app/about/page.tsx`: contact scraping / enrichment, email sending, real auth and roles, live CRM integration |

### C. Carry-overs
| Item | Status | Evidence |
|---|---|---|
| Plan page v5: cash before fest 14.0 / 6.2 / 16.4 / 28.3; stacked +2.1 +3.1 +1.5 +2.6 +5.0 | done | tests "scenarios: 2025 14.0 (20.0)…", "stacked contributions"; demo step 9 (Low 6.2, Base 16.4, Stretch 28.3); data check "Model v5 port" |
| Tiers 60k / 95k / 1.5L / 2.5L; payment terms 17.45L at 14 days (vs 14.2L at 21); cash-only segment averages | done | tests "tiers: …", "payment terms test on 2025 signing dates"; `get_segments` (F&B 97.5k cash only); chat cases 7, 34, 41 |
| Auto-assignment among account owners only; 15 Mar split Meera 6, Nisha 3, Riya 2 | done | `get_rebalance_plan`; test "rebalance: … only to account owners"; chat case 3; demo step 3; DECISIONS #103 |
| Review mode: server-side label + "no recommendations" test | done | `chat()` prefix and draft drop; prompt instruction; chat bank adds a banned-words check to every review-mode case (DECISIONS #101, #104) |
| LLM fallback chain Gemini → Groq → OpenRouter, per-provider pass rates | done in code; pass rates below | `lib/server/llm.ts`, `tests/llm.test.mjs` (network-free); DECISIONS #105–107; `--provider` flag |
| Rerun the full chat bank including previously skipped cases and #19 | done: default chain 42 / 42; Gemini alone 26 / 26 answered (16 not run, quota); Groq alone 6 / 6 answered (36 not answered: rate limits); OpenRouter alone 19 / 20 answered (21 not run, daily cap) | `tests/results/chat-bank*.md` |

### D. Ship
| Item | Status | Evidence |
|---|---|---|
| Secrets: `.env*` ignored, history scanned, service-role key server-only | done | no secret ever committed (exact-value search of every key in `.env.local` over the full history: 0 hits; the README `sb_secret_...` strings are placeholders); `SUPABASE_SERVICE_ROLE_KEY` is read only in `lib/server/db.ts`; `npm run check:bundle` |
| GitHub repo | done | github.com/Raghava-Sriman/sponsorship-growth-center |
| Vercel: linked to the repo, env vars (Supabase, Gemini, Groq, OpenRouter) set for production | done | pushes to `main` deploy; `vercel env ls` shows all six |
| Live Supabase updated to the current SQL | done | applied `sql/supabase_migrate.sql` through the Supabase MCP in one transaction (DECISIONS #112), then `reset_demo_data()`; `npm run test:rpc:live` 3 / 3, `npm run test:remote` 10 / 10 |
| `npm run demo -- <prod-url> --reset`, chat bank on production, production reset | done | demo: all data and page steps pass (27.3 → 32.8, 17 → 18), one chat check fixed after; chat bank once on production: 26 pass, 2 fail, 15 data-only of 43; production reset (17 of 28, 0 tasks) |

## 1. Data rules
| Item | Status | Evidence |
|---|---|---|
| Dedupe on stable IDs; drop blank rows | done | `scripts/lib/dataset.mjs`; test "raw -> deduplicated counts"; data checks rows 1–3 |
| Version histories as of end of day IST; no later outcome in an earlier snapshot | done | `qualification_asof`, `opportunities_asof`, `cutoff()`; checks "19 vs 20 Mar", "14 vs 15 Mar" |
| Pre-event cutoff 12 Apr 2025 10:00 | done | `get_cutoff_snapshot()` + `sgc.cutoff_at` in `cutoff()`; check "Mobility dormant at the cutoff vs 20 Apr" (18 vs 20); DECISIONS #93 |
| Default as-of 15 Mar 2025 | done | `settings.default_as_of`, `lib/format.ts`; test "15 Mar 2025 (default date)" |
| After 13 Apr: Review mode banner, results only, no bot recommendations | done | `ReviewBanner` (`components/Nav.tsx`), `get_decision_flags` review rows, `propose_tasks` refusal; test "review mode only after 13 Apr"; chat case 19 |
| Edits dated to the as-of date; insert history rows, never overwrite | done | `change_opportunity_stage`, `change_qualification`, `open_opportunity`; test "open an opportunity for an idle brand" (earlier date unchanged) |

## 2. Model (sponsor_model_v5.py)
| Item | Status | Evidence |
|---|---|---|
| Exact port; older model files removed | done | `plan_run`, `plan_scenarios`, `plan_2026`, `plan_bets`, `plan_capacity` (`sql/03_app.sql`); `sponsor_model_v4.py` deleted; `tests/model_v5_check.py` + crosscheck "2026 plan matches sponsor_model_v5.py" |
| Plan page with editable assumptions; everything recalculates | done | `app/plan/page.tsx` (AssumptionRow), `/api/plan` what-if |
| Scenarios 14.0 (20.0) / Low 6.2 (10.4) / Base 16.4 (23.5) / Stretch 28.3 (33.3), 2025 labelled "modelled, no payment data" | done | test "scenarios: 2025 14.0 (20.0)…"; data check "Model v5 port" |
| Renewal-rate assumption shown; stretch depends on it | done | assumption `close_rate_existing` "Repeat-type close rate (renewal-rate assumption)"; Plan page warning (at 60% → ₹21.1L) |
| Stacked +2.1 / +3.1 / +1.5 / +2.6 / +5.0 | done | test "stacked contributions" |
| Standalone 3.4 / 2.1 / 3.1 / 2.0 / 1.5 | done | test "bets: standalone…" |
| Tiers Associate 60k / Partner 95k / Gold 1.5L / Title 2.5L (one slot); Gold/Title category exclusivity; 40 slots | done | `tiers`, `assign_tier`, `get_tier_inventory`; Pipeline tier picker; test "tiers: … category exclusivity" |
| Ceiling = min(inventory 31.9, hours 37.7) = 31.9 | done | `plan_capacity` (inventory_ceiling_lakh, ceiling_lakh, binding); test "ceiling = min(…)" |
| Hours 424 + 394 = 818 of 1,200; weeks input; 8 weeks over capacity | done | test "hours: 424 pipeline + 394 bets"; Plan page weeks form |
| Budget: acquisition ₹15k (warm 10k, inbound 5k); add-on delivery charged to add-on revenue | done | `seed_budgets_costs`; Plan page Budget card; test "budgets … acquisition ₹15,000" |
| Team of 10 roles | done | `team_roles`, `get_team_roles`; test "team of 10 [A]" |
| Payment terms input: 2026 net-14, sign-by T-35; 2025 history 21 days; test 14.2 / 17.45 / 11.8 | done | assumptions `payment_terms_2026_days`, `sign_by_days_before`; `get_payment_terms_test`; Plan page terms card with a days input; test "payment terms test on 2025 signing dates" |

## 3. Initiatives
| Item | Status | Evidence |
|---|---|---|
| Five bets in the deck's order; score = standalone × confidence (1.0 / 0.7 / 0.5 / 0.4) | done | `seed_initiatives`, `plan_bets`; test "initiatives (v5)…" (2.38 / 2.1 / 3.1 / 0.8 / 0.75) |
| Owner, hours, ₹ budget, KPI current vs need, flag, linked tasks | done | `get_initiatives` (owner_role, mechanism, budget, flags); `app/initiatives/page.tsx` |
| B1 payment terms: signed by T-35 → cash received by T-7, need 85%; 30 h | done | `get_payment_terms_kpi`; test "payment terms KPI" |
| B2 7-day rule: proposal within 7 days (2025: 1 of 60) + idle (target 0); auto-assign to fewest open opps; escalate day 7; 84 h | done | `get_seven_day_rule`, `get_rebalance_plan`; Pipeline "Assign to" column; tests "7-day rule…", "rebalance…" |
| B3 warm-intro engine: warm brands/week need 2 → meetings; sourcing 24 × 2 × 30% ≈ 15; 170 h | done | flag `warm_intros`; initiative mechanism text |
| B4 outcome add-ons: attach 25%, guardrail avg deal ≥ ₹1.0L; 25 h | done | flag `addons` (insufficient data in 2025) |
| B5 inbound data room: inbound brands/week need 1 → meeting rate; 85 h | done | flag `inbound_page`; test "inbound page KPI" |
| Whole-target row: owner head; cash vs weekly plan; pace 8 by T-45, 18 by T-30 | done | `TARGET` initiative; `get_cash_plan`, `get_pace`; test "pace milestones" |
| Considered, not chosen (cold 20-brand test, decoy pricing, CSR, F&B 0.4, in-kind as cash) | done | `considered_bets`; test "considered, not chosen" |
| Non-overlapping bands; insufficient data under 10 proposals / 3 weeks | done | `get_decision_flags`, thresholds `min_sample`, `min_weeks`; test "slide-3 flags: … non-overlapping bands" |

## 4. Cash
| Item | Status | Evidence |
|---|---|---|
| Contracted, scheduled, collected as three numbers | done | Command center cash card; `get_cash_position` |
| Simulated payments labelled [S] everywhere; rule in README | done | `seed_payments`, `SimulatedBadge`/`Sim`; README "Simulated payments rule" |

## 5. Pages and workflow
| Item | Status | Evidence |
|---|---|---|
| Navigation groups exactly as the brief (+ "More" for extra pages) | done | `components/Nav.tsx` |
| Command center: 4 KPI cards, north star, loop stepper + Next week | done | `app/page.tsx`, `WeeklyLoop` |
| Forecast with rates shown + coverage | done | `get_forecast` (coverage), home forecast card |
| Deadlines: T-40, T-35, T-30, T-7; red rows; alerts → Create task (confirm) | done | `get_deadlines` (t35_date, red_t35), `app/deadlines/page.tsx`; demo step 9 |
| Role switcher: head team table, owner-only views | done | `lib/server/role.ts`, `components/team.tsx` |
| Campaigns: create/edit, reassign, dates, ₹ cost table per campaign and initiative, cost per ₹ raised | done | Campaigns page "Manage campaigns", `/budgets`; test "budgets" |
| Audience card 2,050 / 2,775 (1,430 / 1,345) / 2,800 / 2,200 | done | `get_audience`; remote test "round 3 live" |
| Segment view, cash-only averages (Mobility 1.11L, F&B 97.5k, Media 83k, Consumer 90k, Education 88k, Personal care 2.0L) | done | `get_segments`; Campaigns page "Segments"; data check "F&B average" |
| Funnel stage named "Qualified" | done | `app/page.tsx` funnel |
| Sponsor results report per sponsor (proof status [S]) → renewal task at T+14 | done | `get_sponsor_report`, `create_renewal_task`, `app/report/page.tsx` |
| Renewal list | done | `app/renewals` |
| Data checks page: live pass/fail vs section 7 | done | `get_data_checks` (27 rows) |
| Replay slider 20 Jan – 12 Apr: pace, flags, top action, what happened next | done | `app/replay`, `get_replay_week`; test "replay week and backtest" |
| What changed between two dates | done | `explain_change`, `app/changes` |
| Download / upload dataset, re-run checks, show differences | done | `app/api/dataset`, `lib/server/reseed.ts`; test "full reload" |
| Edit log, Reset with confirm, guided demo, [S] badges, Indian ₹ | done | `app/log`, `components/admin.tsx`, `components/GuidedDemo.tsx` |

## 6. Chatbot
| Item | Status | Evidence |
|---|---|---|
| Tools only; all listed tools (incl. run_plan_scenario v5, explain_change, monday_brief, draft_outreach, propose_tasks draft-only) | done | `lib/server/chat.ts` |
| Tags [D]/[A]/[S]; "More certain with" line; cannot-answer names the field | done | system prompt rules 4–6; chat cases 5, 16, 17, 28 |
| Quota/error message; cached identical calls; live model list; unread badge | done | `candidateModels`, `cachedRpc`, `components/ChatPanel.tsx` |

## 7. Test bank
| Item | Status | Evidence |
|---|---|---|
| SQL-level expected values (every bullet in section 7) | done | `tests/metrics.test.mjs`, `get_data_checks` (27 / 27) |
| Chat-level cases (42): 42 pass on the default chain (per-provider table in the README) | done | `scripts/test-chat.mjs`, `tests/results/chat-bank.md` |
| Demo workflow detect → diagnose → decide → execute (11 tasks) → measure in `npm run demo` | done | `scripts/demo.mjs`; all steps pass locally |

## 8. Reliability, security, submission
| Item | Status | Evidence |
|---|---|---|
| Service-role key server-only; build grep | done | `npm run check:bundle`: PASS, 57 client files |
| RLS anon read-only | done | `sql/04_security.sql`; remote test "anon key" |
| Daily cron keep-alive | done | `vercel.json`, `app/api/cron/ping` |
| README sections | done | `README.md` |
| Live Supabase updated to the new SQL | done | Supabase MCP (DECISIONS #112–113) |
| Redeploy | done | pushed to `main`; Vercel production deployment Ready |
