# STATUS (round 4 brief)

Audit of the round-4 brief, sections 1–8, against the code at commit `98937f8` (before this round).
Legend: **done** / **partial** / **missing**. Evidence is a file, function or test name.
This file is rewritten at the end of the round with the final state.

## Step 0 baseline (before any change)
- `npm test` (offline PGlite): 83 / 83 pass.
- `npm run test:remote` (live Supabase): 10 / 10 pass.
- `npm run demo -- https://sponsorship-growth-center.vercel.app --reset`: steps 1–3 pass; step 4 failed on a network error (`fetch failed: ECONNRESET`) before the reset ran, so the reset was run by hand (`node scripts/reset-app-data.mjs`).
- The deck in the repo (`RISA Growth APM – Sponsorship Growth.pdf`) and the newer `../RISA Growth APM – Sponsorship Growth – Raghava.pdf` both still show the v4 numbers (base 16.1, tier ladder, "Partner as decoy"). The brief says v5 (base 16.4 at 60% close, add-ons, new tier prices). The brief wins; see DECISIONS #77.

## 1. Data rules
| Item | Status | Evidence |
|---|---|---|
| Dedupe on stable IDs, drop blank rows | done | `scripts/lib/dataset.mjs`; test "raw -> deduplicated counts" |
| Version histories as of end of day IST; no later outcome in earlier snapshot | done | `qualification_asof`, `opportunities_asof`; tests "19 vs 20 Mar", "14 vs 15 Mar" |
| Pre-event cutoff 12 Apr 2025 10:00 | partial | `event_start()` used for cash; no explicit "at cutoff" metric view (Mobility dormant 18, 24 / ₹22.4L at cutoff) |
| Default as-of 15 Mar 2025 | done | `settings.default_as_of`; `lib/format.ts` |
| Review mode after 13 Apr: banner, results only, bot does not recommend | done | `is_review_mode`, `ReviewBanner` in `components/Nav.tsx`, `propose_tasks` refusal in `lib/server/chat.ts` |
| Edits dated to the as-of date, insert history rows | done | `change_opportunity_stage`, `change_qualification`; DECISIONS #21–22 |

## 2. Model (sponsor_model_v5.py)
| Item | Status | Evidence |
|---|---|---|
| Port v5 exactly, remove older model files | missing | SQL is a v4 port (`plan_run`), `sponsor_model_v4.py` still in repo |
| Scenarios 2025 14.0 (20.0) / Low 6.2 (10.4) / Base 16.4 (23.5) / Stretch 28.3 (33.3) | missing | v4 shows base 16.1, no Low |
| Renewal-rate assumption shown; stretch depends on it | partial | `close_rate_existing` exists but not labelled as the stretch's dependency |
| Stacked +2.1 / +3.1 / +1.5 / +2.6 / +5.0 | partial | stack exists, but named "tier ladder" |
| Standalone 3.4 / 2.1 / 3.1 / 2.0 / 1.5 | missing | v4 standalone (upfront terms vs base not in v5 form; tier ladder 2.0 not add-ons) |
| Tiers Associate 60k / Partner 95k / Gold 1.5L / Title 2.5L (one slot), Gold/Title category exclusivity, 40 slots | missing | old tiers Bronze/Silver/Gold in `get_outreach_context` |
| Ceiling = min(inventory 31.9, hours 37.7) | partial | hours ceiling only (`plan_capacity`) |
| Hours 424 + 394 = 818 of 1,200; 8 weeks over capacity | done | `plan_capacity`; test "818 h" |
| Budget: acquisition ₹15k (warm 10k, inbound 5k); add-on delivery charged to add-on revenue | missing | budgets total ₹95,000 incl. tier ladder ₹80,000 |
| Team of 10 roles | missing | |
| Payment terms input: 2026 net-14, sign-by T-35; 2025 uses 21; backtest 14.2 / 17.45 / 11.8 | partial | `payment_terms_days` = 21 re-derives payments; no 2026 terms input, no backtest |

## 3. Initiatives
| Item | Status | Evidence |
|---|---|---|
| Five bets in the brief's order (payment terms, 7-day, warm, add-ons, inbound) | missing | `seed_initiatives` has the v4 order and tier ladder |
| Score = standalone × confidence (1.0 / 0.7 / 0.5 / 0.4) | partial | v4 scores; no low-medium 0.5 for inbound by name |
| Owner role, hours, ₹ budget, KPI current vs need, flag, linked tasks | partial | all but owner role; KPIs are v4 |
| Bet 1 KPI: signed by T-35 -> received by T-7, need 85% | missing | v4 KPI is "signed cash received before T-7" |
| Bet 2 KPI: proposal within 7 days (2025: 1 of 60) + idle (target 0); auto-assign + escalate on day 7 | partial | v4 measures opportunity within 7 days; idle list exists; no auto-assign |
| Bet 3 KPI warm brands/week; sourcing 24 × 2 × 30% ≈ 15 | partial | KPI exists; sourcing line missing |
| Bet 4 add-on attach 25%, guardrail avg deal ≥ ₹1.0L | missing | v4 tier ladder |
| Bet 5 inbound brands/week, need 1 | done | `get_inbound_page` |
| Whole-target row: cash received vs weekly plan; pace 8 by T-45, 18 by T-30 | partial | pace done (`get_pace`); weekly cash plan missing |
| Considered, not chosen (cold 20-brand test, decoy pricing, CSR, F&B 0.4, in-kind as cash) | partial | `considered_bets` has F&B, CSR, cold |
| Non-overlapping bands; "insufficient data" under 10 proposals / 3 weeks | missing | bands overlap in text; no insufficient-data state |

## 4. Cash
| Item | Status | Evidence |
|---|---|---|
| Contracted, scheduled, collected as three numbers | partial | all three in `get_cash_position`, not shown together as a trio |
| Simulated payments labelled [S], rule in README | done | `seed_payments`, `SimulatedBadge`, README "Payments" |

## 5. Pages and workflow
| Item | Status | Evidence |
|---|---|---|
| Navigation groups and names | partial | `components/Nav.tsx`; extra items, "Sponsor results report" missing |
| Command center: 4 KPI cards, north star, loop stepper + Next week | done | `app/page.tsx`, `components/Nav.tsx` |
| Forecast with rates shown + coverage | partial | `get_forecast`; no coverage |
| Deadlines: T-40, T-35, T-30, T-7 markers, red rows, alerts -> confirm | partial | no T-35 |
| Role switcher (head team table / owner-only) | done | `lib/server/role.ts`, `components/team.tsx` |
| Campaigns: create/edit, reassign, dates, cost table, cost per ₹ | done | `app/owners`, `app/budgets`, `upsert_campaign` |
| Audience card 2,050 / 2,775 / 2,800 / 2,200 | done | `get_audience`; remote test "round 3 live" |
| Segment view, cash-only averages | missing | |
| Funnel stage named "Qualified", not "Conversations" | missing | `app/page.tsx` funnel says "Conversations" |
| Sponsor results report per sponsor + renewal task at T+14 | partial | Results + Deliverables pages; no per-sponsor report, no T+14 task |
| Renewal list | done | `app/renewals` |
| Data checks page with live pass/fail vs section 7 | partial | `get_data_checks` covers 9 traps, not all section 7 values |
| Replay slider 20 Jan – 12 Apr: pace, flags, top action, what happened next | done | `app/replay`, `get_replay_week` |
| What changed between two dates | done | `explain_change`, `app/changes` |
| Download / upload dataset with re-run checks and diff | done | `app/api/dataset`, `lib/server/reseed.ts` |
| Edit log, reset with confirm, guided demo, [S] badges, Indian ₹ | done | `app/log`, `components/admin.tsx`, `components/GuidedDemo.tsx` |

## 6. Chatbot
| Item | Status | Evidence |
|---|---|---|
| Tools only; all listed tools | done | `lib/server/chat.ts` (run_plan_scenario is v4) |
| Tags + "More certain with" line; cannot-answer with field | done | system prompt in `lib/server/chat.ts` |
| Quota / error message, cache, live model list, unread badge | done | DECISIONS #38, #43, #75 |

## 7. Test bank
| Item | Status | Evidence |
|---|---|---|
| SQL-level cases | partial | most in `tests/metrics.test.mjs`; v5 plan, payment-terms backtest, Mobility dormant, proposal->confirm median, cash-only F&B missing |
| Chat cases | partial | `scripts/test-chat.mjs` (28 cases, v4 plan values) |
| Demo workflow detect -> diagnose -> decide -> execute (11 tasks) -> measure in `npm run demo` | partial | demo drafts 3 tasks, no measure step |

## 8. Reliability, security, submission
| Item | Status | Evidence |
|---|---|---|
| Service key server-only, bundle grep | done | `npm run check:bundle` |
| RLS anon read-only | done | remote test "anon key" |
| Daily cron keep-alive | done | `vercel.json`, `app/api/cron/ping` |
| README sections | partial | needs v5, payment terms, test results |
| Redeploy | pending | |
