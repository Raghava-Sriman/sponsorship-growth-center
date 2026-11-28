# USABILITY: persona task tests (29 Nov 2026)

Run: `node scripts/persona-test.mjs https://sponsorship-growth-center.vercel.app` (headless Edge on production, analyst mocked, data reset before and after, 0 live AI calls). Clicks are real clicks counted by the script; typing is not counted. Results are in `tests/results/persona-test.json`.

| Persona | Task | Budget (clicks) | Measured | Result |
|---|---|---|---|---|
| Sponsorship head (you) | Cash vs target | 0 | 0 | pass: north star, forecast and the Base comparison are on the first screen |
| | Why we are behind | 1 | 1 | pass: the "Why are we behind?" button opens the Copilot and asks; the answer cites 17 of 28 |
| | Assign idle brands and create tasks | 3 + Confirm | 4 (open During menu, open Pipeline, Rebalance, Confirm) | pass: 11 tasks (Russel 6, Sagar 3, Sunitha 2) |
| | Who is overloaded | 1 | 0 | pass: the team table on the home page shows hours against 10 h, handoffs waiting and the load label |
| Russel (account owner) | My to-dos | 1 | 0 | pass |
| | Move a deal to confirmed | 2 | 2 (stage, Save) | pass: confirmed 17 to 18 |
| | Partial payment | 2 | 1 (Quick update, then the amount in the prompt) | pass: invoice shows "part paid" |
| Prem (brand owner) | Hand off a qualified brand | 2 | 1 (plus the confirm dialog) | pass: a deal is opened |
| Evaluator | Change a Plan assumption | 1 | 1 (type, Apply) | pass |
| | Add a new deal under a minute | under 1 min | not automated | the form has seven fields; the tour step "Add a sample deal" does it in one click |
| | Reset demo data | 2 + confirm | 2 (open, Reset) after typing RESET | pass |

## Issues found and fixes

| Issue | Persona | Fix |
|---|---|---|
| "Why are we behind?" took two clicks (open Copilot, pick a question) | Head | Added a **Why are we behind?** button to the Command Center header: one click |
| Prem, with 126 brands and no deals, looked idle because the team table did not show hours | Head | Team table shows handoffs waiting, estimated hours a week against 10 h, follow-ups due and a load label ("near capacity (mostly handoffs)") |
| Editing a deal at 15 Mar that has a later change in the data showed a raw SQL message ("effective_at ... is before the latest version") | Russel | Friendly text: "This deal already has a later change on <date>. Move the as-of date to that day or later to edit it; earlier snapshots stay as they are." |
| Unknown pages and server errors showed the framework's default pages | Everyone | Friendly 404 and error pages with a way back |
| Tasks could be confirmed twice from a draft | Head | The draft id is an idempotency key: the second confirm returns the same tasks and writes nothing |
| First test run failed on a weak wait (the test, not the app) | Test | The test now waits for the data to change instead of a text on the page |

## Still open

- The new-deal form has seven fields; a short form with a brand search and smart defaults would be faster. Not changed tonight.
- The Kanban view for the Pipeline was skipped (P1).
- Contrast and focus rings were not re-measured with an audit tool tonight; layout was not re-checked at 390 px in a browser.
