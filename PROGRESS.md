# PROGRESS (overnight run, 29 Nov 2026)

Status: done / partial / blocked. Commit = the commit that finished the section.

| # | Section | Status | Notes |
|---|---|---|---|
| 0 | Catch up and audit | done | `LIVE_AUDIT.md` (before and after). MCP project URL matches `NEXT_PUBLIC_SUPABASE_URL`. |
| 1 | SponsorOS brand | done | Logo (`public/logo.svg`, `app/icon.svg`, `components/Logo.tsx`), tagline, section names in nav and page titles. README and DEMO.md in the docs pass. |
| 2 | Display names | done | `lib/names.ts` applied once in `rawRpc`; `team_display_names` table mirrored by a test; tooltip "dataset name" via `NameTips`; search matches both names. |
| 3 | One source of truth | partial | Rules table now has the renewal check row and flag; backtest wording; date-correct findings were already done. Money stays in exact `numeric` rupees, not integer paise (DECISIONS). |
| 4 | Forecast | done | shrunk rate x stage factor x time factor, one pure formula, PRD fixture test (3.60L then 3.75L), 15 Mar forecast 24.6 vs actual 24. |
| 5 | Collections | done | Cash-first cards, ledger (verified, TDS, refunds, reference, idempotent), payment scenario what-if with Save as default, campaign economics. Per-invoice "paid early / partial / delayed / not paid" quick updates already existed. |
| 6 | Population drill-downs | done | `/populations`, `get_population`, tests for 55 / 18 / 12 / 1 of 48 / 33 of 48. |
| 7 | Workload and actions | done | Team table hours vs 10 h, handoffs, follow-ups; rule-based actions with confirm; top 3 actions already ranked by cash per hour. |
| 8 | Pipeline usability | done | Search, sortable columns, stage age, next action. Kanban skipped (P1). |
| 9 | Copilot | done | "How I got this" trace, Proof page, evals E01-E40 (tool layer: 19 pass, 11 covered elsewhere, 10 not run here), idempotent confirm, 3 live questions asked (1 pass, 1 data-only, 1 fail), mocked checks 11/11. |
| 10 | PM quality pass | partial | AUDIT.md, USABILITY.md (persona tests 10 of 10 automated pass); contrast and 390 px not audited. |
| 11 | Tour, demo, docs, ship | done, with a caveat | Docs done; shipped and reset. Tour passes 23/23 on a local production build, not on production (timing; BLOCKED.md). See FINAL_REPORT.md. |
