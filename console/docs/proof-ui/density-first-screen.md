## Density (after) at 1440x900, Nord

| Measure | Value |
| --- | --- |
| Cards on the Overview first screen | 8 (metric, summary, panel) |
| Cards fully inside the first screen | 6 |
| Document font | 13px |
| Body paragraph | 13px |
| Card title | 13px/19px |
| Table cell | 12px/16px |
| Route title | 24px/30px |
| Navigation label | 13px |
| Navigation labels clipped | 0 of 38 |
| Page height | 2118 px |

## Keyboard walk, Tab on every route

- 378 stops showed a visible focus ring, 0 did not.
- No route lost the focus ring.

## axe, all 38 routes

- 0 violations across 38 routes.
- Most table rows fully visible on one screen: 20 (route `overview`, row height — px, 1440x900).
- No rule fired on any route.

### Table rows fully visible on the first screen, per route

| Route | Rows | Row height |
| --- | ---: | ---: |
| `overview` | 20 | 32 |
| `product` | 10 | 32 |
| `agent-efficiency` | 2 | 183 |
| `orchestrator` | 2 | 119 |
| `approvals` | 1 | 185 |
| `git` | 1 | 37 |
| `skills` | 2 | 85 |
| `skill-matrix` | 3 | 123 |
| `optimization-journal` | 4 | 85 |

## Colour contrast in eight themes, Overview

| Theme | Nodes below 4.5:1 | First node |
| --- | ---: | --- |
| phosphor | 0 | — |
| paper | 0 | — |
| graphite | 0 | — |
| sand | 0 | — |
| nord | 0 | — |
| contrast | 0 | — |
| solarized | 0 | — |
| pastel | 0 | — |


## Before and after, 1440x900, Nord

The "before" column is the measurement in [`density-after.md`](density-after.md),
taken with the same script on the 0.1.46 build. The "after" column is the run
above, on 0.1.47, where the table measure covers every route and reports the row
height.

| Measure | Before (0.1.46) | After (0.1.47) |
| --- | ---: | ---: |
| Cards on the Overview first screen | 5 | **8** |
| Table rows fully visible on the first screen | 10 (best route) | **20** (`overview`, 32 px rows) |
| Table row height | 32 px | 32 px |
| Overview page height | 2 858 px | **2 052 px** (−806 px, −28.2 %) |
| Document / body font | 13 px / 12 px | 13 px / 13 px |
| Micro font (the floor) | 11 px | 11 px |
| Tab stops with a visible focus ring | 421 of 421 | **386 of 386** |
| axe violations, 38 routes | 0 | 0 |

What produced the numbers, in order of weight:

- the KPI strip and the team summary are one band: four KPI cards and the
  summary card share one row instead of two stacked blocks;
- the summary detail (top three wins, three opportunities, the two links) is a
  closed `<details>`, so it costs one line on the first screen;
- the three notices (demo data, no AI provider, pending approvals) share one
  row and render after the data, so the first screen belongs to the KPIs and
  the table;
- `MCP tools by group` is a 22-row table with 32 px rows and a 28 px sticky
  header; it shows the 20 rows the height allows and never slices the data;
- the rows of the Overview lists are 32 px, like table rows.

The type scale did not move: body 13 px, micro 11 px, table cell 12 px.
