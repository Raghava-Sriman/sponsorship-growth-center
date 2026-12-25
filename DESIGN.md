# SponsorOS design: "Monday ledger"

A working ledger a team opens every Monday, read in a lit room on a laptop or a phone. One thing per screen is large; everything else is quiet and ruled.

## Directions considered
- **Monday ledger (chosen).** Light page, ink type, thin rules, one blue action colour, large tabular figures, the forecast chart as the one large object. Fits a data tool read weekly, and puts attention on numbers and the next action.
- **Scoreboard (rejected).** Dark bands and very large orange numerals. Good for a wall display; orange would collide with the amber "attention" state and tire a weekly user.
- **Planner (rejected).** Warm paper, serif headings, notebook feel. Friendly, but reads as an editorial template and fights dense tables.

## Colour roles (light only)
| Role | Token | Value | Use |
|---|---|---|---|
| Page | `--bg` | `#fbfbfc` | page background |
| Surface | `--surface` | `#ffffff` | panels, menus, inputs |
| Sunken | `--surface-2` | `#f2f3f5` | hover, table head on phones |
| Ink | `--text` | `#14171c` | text |
| Quiet ink | `--muted` | `#4f5763` | secondary text (7:1 on page) |
| Rule | `--border` | `#dde0e6` | dividers |
| Strong rule | `--rule-strong` | `#14171c` | section starts |
| Action | `--accent` | `#1854b4` | links, primary buttons, actual line, focus |
| Brand | `--brand` | `#d9531e` | the logo only |
| Problem | `--bad` / `--warn` | `#a81d12` / `#7a4f00` | real problems only, always with a word |
| Fine | `--good` | `#0b6b21` | confirmations |

## Type
Public Sans (made for government data services: plain, with true tabular figures). Sizes: 12 (labels, minimum), 14 (body and tables), 16 (lead), 20 (section heading), 28 (page heading), 40 (the three numbers; 32 on phones), 48 (front headline; 32 on phones). Weights 400, 600, 700. Headings balanced, letter-spacing -0.01em on 28 and up.

## Space, shape, rules
4 px steps: 4, 8, 12, 16, 24, 32, 48, 64. Radius 4 px for controls and panels; nothing pill-shaped except status words. Sections are separated by a rule and space, not by boxes. A panel with a border is for a thing you act on; never a panel inside a panel. No shadows except floating menus and the Copilot.

## Charts
Actual: solid 3 px accent. Forecast: dashed accent. Target: dashed ink, labelled. Labels sit on the chart, at a size that stays readable at 390 px (the chart draws a narrow version there). Every chart has a sentence that says the same thing. No gridlines beyond the baseline, no fills, no legends.

## Motion
One authored moment: a confirmed task settles into its place (200 ms, ease-out, opacity and 6 px). Everything else is instant or a 120 ms colour change. `prefers-reduced-motion` removes movement.

## Never
Purple or blue-violet gradients, glass, glows, blobs, particles, animated backgrounds, gradient text, typewriter headings, emoji or sparkle icons, pill badges above headings, eyebrow labels, rows of identical icon-title-text cards, cards inside cards, coloured side stripes, large radius everywhere, slogans.
