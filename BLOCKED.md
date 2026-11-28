# BLOCKED and deferred (overnight run, 29 Nov 2026)

Nothing was blocked by a login: GitHub, Vercel and the Supabase MCP all worked. These items were not finished, with the reason.

| Item | Why not done | What is in place instead |
|---|---|---|
| Kanban view on the Pipeline (P1) | Skipped for time; the brief said to skip if short | Searchable, sortable table with stage age and next action; every edit goes through the validated form |
| Money as integer paise | Would touch every money column and function and risk the passing tests; no precision gain (all amounts are whole rupees, `numeric` is exact) | Logged in DECISIONS 146 and the README limitations |
| Prem labelled "overloaded" | The brief's own numbers do not reach it: 8 handoffs x 1 h = 8.0 h of 10 h | Label reads "near capacity (mostly handoffs)" (DECISIONS 149) |
| PRD case E23 (custom target Rs 28.3L to Rs 25L) | The Plan page targets are scenario inputs; no deterministic function takes a custom target | Recorded as "not run here" on the Proof page |
| PRD cases that need the analyst's wording (E15, E17-E21, E26, E27, E29) | The 3 live calls were reserved for questions 1, 5 and 9; everything else is mocked, and a mock cannot test wording | Recorded as "not run here"; their evidence functions are tested |
| Live question 5 | Every AI provider was out of free quota | The labelled data-only answer was recorded (not counted as an AI answer) |
| Live question 9 | Gemini replied "the data can't answer" although the forecast tools exist | Recorded as a fail on the Proof page; the deterministic test E25 covers the same calculation |
| Task deletion with undo | The app has no task delete, so there is nothing to undo | n/a |
| Contrast (WCAG AA) and 390 px layout audit | No audit tool was run in this session | Listed as open in USABILITY.md |
| New-deal-under-a-minute persona test | The form has seven fields; not automated | The tour step performs it in one click |

| Guided-tour test on production | Steps 9, 11-13 and owner steps 1 and 4 timed out on cold pages after writes (cold home page about 6 s, up to 20 s under load, was 2.7 s). The 11 tasks were in the database, so these were timing failures, not missing data. Later runs looked stalled because the test's output is buffered | The same test passes 23 of 23 locally on the production build with in-memory data and a mocked analyst (`tests/results/tour-test.json`); the persona test passes on production |
