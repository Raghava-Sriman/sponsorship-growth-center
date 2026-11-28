# FINAL REPORT (overnight run, 29 Nov 2026)

Production: https://sponsorship-growth-center.vercel.app (Vercel deployment Ready, data reset to the clean seeded state). Repo: https://github.com/Raghava-Sriman/sponsorship-growth-center (branch `main`).

## 1. LIVE_AUDIT results, before and after

| Item | Before | After |
|---|---|---|
| a) Cold campaigns finding on 15 Mar | already fixed (1 confirmed, Rs 80,000) | fixed, and 20 Mar still reads 0 |
| b) Warm probabilities near 99% | **still broken** (0.9048 at every stage) | fixed: warm 0.543 / 0.633 / 0.769 / 0.860, cold 0.24 to 0.38 |
| c) Rules wording differs from the deck | already fixed | fixed, and the wording test now covers data files and the README |
| d) 2026 bets judged on 2025 data | labelled, but verdicts could read bare | every bet flag reads "2025 backtest: <signal>. A 2026 pilot is needed to confirm." |
| e) Payments always on the due date | by design, no scenarios | ledger plus a what-if scenario; replay default unchanged |
| f) Workload ignores brand ownership | Prem looked idle | Prem: 126 brands, 8 handoffs, 8.0 of 10 h, "near capacity (mostly handoffs)" |

Details: `LIVE_AUDIT.md`.

## 2. Issues fixed, by severity

**High (correctness)**
- Forecast engine rebuilt: shrunk rate x stage factor x time factor; one pure cash formula; the PRD fixture reproduces Rs 3.60L then Rs 3.75L; 15 Mar projects 24.6 deals against the 24 that finally confirmed (the old engine said 26.9).
- North star now reads a payment ledger: only verified receipts up to the event start count; partial, late, TDS, refunds, references and idempotent re-import behave as specified.
- Confirming a draft twice used to be able to create duplicate tasks; the draft id is now an idempotency key.
- Cost per rupee and net cash contribution show "unknown", not 0, when no costs are recorded.

**Medium (decision quality and clarity)**
- Cash-first Command Center (verified cash, forecast, weekly cash pace vs plan, unpaid invoiced value); deal counts moved to a secondary row.
- Drill-down lists for 55 qualified, 18 without a deal, 12 waiting 7+ days, 1 of 48 meeting the SLA, 33 of 48 eventually proposed.
- Team table shows handoffs, hours against 10 h and a load label; rule-based actions with confirm.
- Rules table gets the renewal check; backtest wording on every 2026 bet flag.
- Payment scenario what-if (97% on time [A]) that never overwrites saved defaults.

**Low (polish)**
- SponsorOS brand (logo, tagline, section names), display names with dataset-name tooltips, one vocabulary ("deal"), friendly 404 and error pages, friendly message instead of raw SQL on a blocked history edit, "Why are we behind?" button, searchable and sortable deal table with stage age and next action, "How I got this" trace, Proof page, About "How the numbers are made".

## 3. Test totals (only what actually ran)

- `npm test`: **232 / 232 pass** (includes the display-name, ledger, forecast, drill-down, rule-action, E36-E40 and stored-answer tests).
- PRD controlled fixture: pass (Rs 3.60L, then Rs 3.75L; collection 60% then 76.67%).
- PRD evaluation cases E01-E40: **19 pass** at the tool layer, **11** covered by the ledger/draft/forecast tests, **10 not run here** (need the analyst's wording, or E23 deferred). Reasons are on `/proof`.
- Mocked analyst checks (`chat-mock-test.mjs`): **11 / 11 pass**, 0 AI calls.
- Persona tests on production: **10 of 10 automated tasks pass** (the 11th, "add a new deal under a minute", is not automated).
- Production checks: see "Final production checks" at the end of this file.

## 4. The three live AI questions and their answers (three questions asked; a question that falls through the provider chain may contact more than one provider)

| # | Question (15 Mar 2025) | Provider | Result |
|---|---|---|---|
| 1 | Did any cold deal remain confirmed on 15 Mar 2025? | Groq gpt-oss-120b | **Pass.** "Yes, 1 cold deal was still confirmed: Rs 80,000 [D][S]." It did not mention the 20 Mar withdrawal. |
| 5 | What if warm conversion drops to 60%? | none (every provider out of quota) | **Data-only answer**, labelled; not an AI answer. |
| 9 | I changed the value of Evergreen Pantry (O048) from 90,000 to 1,80,000. What is the forecast now? | Gemini flash-lite | **Fail.** The edit saved, but the model wrongly said the data cannot answer. The deterministic test E25 covers the same calculation. |

Recorded in `tests/results/live-proof.json` and on `/proof`. Production was reset afterwards.

## 5. Persona task results

See `USABILITY.md`. Head: cash vs target 0 clicks, why behind 1, assign idle brands and create tasks 4 (3 + Confirm), who is overloaded 0. Russel: my to-dos 0, move a deal to confirmed 2, partial payment 1. Prem: hand off a qualified brand 1. Evaluator: change a Plan assumption 1, reset demo data 2 (+ typing RESET). One real problem was found and fixed: a deal with a later change in the data could not be edited at an earlier as-of date and showed raw SQL text; it now says what to do.

## 6. Deferred, with reasons

`BLOCKED.md`: Kanban (P1), integer paise, Prem "overloaded" label (the arithmetic gives 8.0 of 10 h), E23, wording-dependent evaluation cases, contrast and 390 px audit, new-deal persona automation.

## What you need to do when you wake up

1. Open https://sponsorship-growth-center.vercel.app and press **Guided tour**, or follow `DEMO.md` (3 minutes). Data is already reset.
2. Read `/proof` (Copilot proof): it shows Q5 and Q9 honestly. If you want Q9 to be a pass, ask it again once the provider quota resets (free quota resets daily); the deterministic tests already cover the calculation.
3. Decide whether Prem should read "overloaded": it needs a handoff cost above 1.25 h. The 1 h is a constant in `get_team` (not yet an editable assumption), so changing it is a small SQL edit.
4. Optional clean-up: the empty staging table `public._migration_chunks` on Supabase can be dropped (`drop table public._migration_chunks;`).

## Final production checks (29 Nov 2026, after the last deploy `b44f7sn8i`, commit 5f9861b plus docs)

- `npm run check:pages`: **88 of 88** page loads OK (22 pages x 4 views).
- `npm run test:rpc:live`: **3 of 3** pass.
- Production state after the last reset: data version 0, 0 tasks, 20 simulated receipts, 17 of 28 confirmed on 15 Mar, forecast 24.6 deals, the six `pay_*` settings present, Experiments shows the B1 on-time need as "85% (plan assumes 97% [A])".
- Persona tests on production: 10 of 10 automated tasks pass (run before the last small SQL change, which only edited that one label).
- Guided tour: **23 of 23 pass locally on the production build** (in-memory data, mocked chat, 0 AI calls). On production the tour timed out on cold pages after writes, so it is not claimed as passed there (see `BLOCKED.md`).
- Speed: a cold home page right after a write takes about 6 s (it was 2.7 s on 28 Nov); warm 0.5 s. See the README "Speed" update.
- `public._migration_chunks` is empty (its rows were deleted); dropping the table itself is left to you.
