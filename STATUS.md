# STATUS (round 4 brief)

Every item in sections 1–8 of the round-4 brief, with evidence (file, function or test name).
Legend: **done** / **pending (needs you)**. The audit taken before any change is in git (`277e7f8`).

Test names below are from `tests/metrics.test.mjs` unless stated. `npm test`: 88 / 88 pass. Data checks page: 27 / 27 pass.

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
| B5 inbound page: inbound brands/week need 1 → meeting rate; 85 h | done | flag `inbound_page`; test "inbound page KPI" |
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
| Chat-level cases (42): 27 pass, 1 fixed but not re-run, 14 not run (quota) | partial | `scripts/test-chat.mjs`, `tests/results/chat-bank.md` |
| Demo workflow detect → diagnose → decide → execute (11 tasks) → measure in `npm run demo` | done | `scripts/demo.mjs`; all steps pass locally |

## 8. Reliability, security, submission
| Item | Status | Evidence |
|---|---|---|
| Service-role key server-only; build grep | done | `npm run check:bundle`: PASS, 57 client files |
| RLS anon read-only | done | `sql/04_security.sql`; remote test "anon key" |
| Daily cron keep-alive | done | `vercel.json`, `app/api/cron/ping` |
| README sections | done | `README.md` |
| Live Supabase updated to the new SQL | **pending (needs you)** | paste `sql/supabase_setup.sql` in the Supabase SQL Editor (no DB password or access token here) |
| Redeploy | **pending** | runs after the SQL step (push to `main` or `npx vercel --prod`) |
