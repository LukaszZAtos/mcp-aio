# UI density and accessibility proof — 0.1.47

What changed in the console look, what the numbers were before and after, and
what is still open. The run is repeatable:

```bash
cd console
npx tsx scripts/ui-density.mts          # density, tab walk, themes
npx tsx scripts/ui-density.mts --before # the same build with the old type tokens
npx tsx scripts/axe-scan.mts            # the full axe scan on 38 routes
```

`--before` repaints the twelve type tokens the console used before this work
(`--text-body: 20px` and so on) on the same bundle, so both numbers come from one
build and one browser. Files: [`density-before.md`](density-before.md),
[`density-after.md`](density-after.md), screenshots in `shots/`
(`overview-1440-nord-<before|after>.png`, `theme-<id>-1440-<before|after>.png`).

## View state in the URL on every route (0.1.48)

[`view-state.md`](view-state.md) is the run for this release. 0.1.47 put `?q=`
and `?tab=` in the URL for the Overview and the coordination hub; 0.1.48 connects
the remaining routes, so 20 routes keep their list or table search in `?q=` and
6 route groups (48 tabs) keep their open tab in `?tab=`.

| Measure | 0.1.47 | 0.1.48 |
| --- | ---: | ---: |
| Routes with a search in `?q=` | 1 (Overview) | **20** |
| Routes with tabs in `?tab=` | 1 (`coordination-hub`) | **6 groups, 48 tabs** |
| Tab lists in one module | no | **`src/lib/view-tabs.ts`** |
| Unit cases for the URL in suite 80 | 5 | **every tab of every route, every search route** |

What stays the same: a search reaches the URL after 250 ms, `Esc` clears it, a
blank search leaves no `q=`, a tab click replaces the URL, a route change pushes
and clears `q` and `tab`, and an unknown value falls back to the default.

## Type scale

| Step | Size | Line | Used for |
| --- | --- | --- | --- |
| `micro` | 11 px | 14 px | key caps, state chips, chart captions |
| `data` | 12 px | 16 px | table cells, metadata, numbers |
| `body` | 13 px | 19 px | descriptions, form labels, list items |
| `label` | 13 px | 18 px | navigation and buttons, medium |
| `h2` | 16 px | 22 px | section and card titles, two lines at most |
| `h1` | 24 px | 30 px | one route title per screen |

`--text-xs` maps to `data`, `--text-sm` and `--text-base` to `body`, `--text-lg`
and `--text-xl` to `h2`, and `--text-2xl` and up to `h1`, so no existing view can
render larger than a route title. 1 612 arbitrary `text-[9px]`…`text-[11px]`
classes across 58 files were replaced with `text-micro` and `text-xs`.

## Density at 1440×900, Nord

| Measure | Before | After |
| --- | ---: | ---: |
| Document font | 20 px | **13 px** |
| Body paragraph | 16 px | **13 px** |
| Card title | 20 px | **13 px** |
| Navigation label | 13 px | 13 px |
| Navigation labels clipped | 0 of 38 | **0 of 38** |
| Overview page height | 3 196 px | **2 052 px** |
| Cards on the Overview first screen | 5 | **8** |
| Table rows on the first screen | 10 | **20** (32 px rows) |

## First screen: 8 cards and 20 table rows (0.1.47)

[`density-first-screen.md`](density-first-screen.md) is the run for this release:
Overview cards, table rows per route with the row height, page height, Tab walk,
axe and the eight palettes, plus a before/after table that points back to
[`density-after.md`](density-after.md). At 1440×900 in Nord:

| Measure | 0.1.46 | 0.1.47 |
| --- | ---: | ---: |
| Cards on the Overview first screen | 5 | **8** |
| Table rows fully visible on the first screen | 10 | **20** |
| Table row height | 32 px | 32 px |
| Overview page height | 2 858 px | **2 052 px** (−28.2 %) |
| Tab stops with a visible ring | 421 of 421 | **386 of 386** |
| axe violations, 38 routes | 0 | **0** |

What changed: the KPI strip and the team summary are one band, the summary detail
is a closed `<details>`, the three notices share one row after the data, and the
Overview carries a 22-row `MCP tools by group` table with 32 px rows and no cap.
The type scale did not move (body 13 px, micro 11 px, table 12 px).

## View state in the URL (0.1.47)

Three parameters carry the view: `view` (the route), `q` (the search) and `tab`
(the open tab). An empty search, the default route and the default tab are absent
from the URL; any other parameter (`lang`) stays where it was.

```text
/?view=coordination-hub&q=lock&tab=blackboard_locks
```

- the search writes after a 250 ms debounce with `replaceState`, and `Esc`
  clears it;
- a tab click replaces, so Back does not walk through tabs;
- a route change pushes and clears `q` and `tab`, so Back returns to the previous
  route with its search;
- unknown values fall back to the defaults instead of breaking a view.

The parser and the composer (`src/lib/view-url.ts`) are pure and covered by suite
80 of `npm test`: empty values, special characters, Polish letters, unknown
parameters, foreign parameters. The runbook section 28 describes the same three
parameters for an operator.

## Keyboard, axe and colour

| Gate | Before | After |
| --- | ---: | ---: |
| Tab stops with a visible focus ring | 406 of 406 | **421 of 421** |
| axe violations on 38 routes, eight palettes | 667 | **0** |
| axe `color-contrast` nodes on Overview, all 8 themes | 0 | **0** |

The 8 theme rows run `axe.run` with `color-contrast` on the Overview page in
Phosphor, Paper, Graphite, Sand, Nord, Contrast, Solarized and Pastel. All eight
read zero, and so does the full scan on all 38 routes.

## axe on 38 routes, in eight palettes

`npx tsx scripts/axe-scan.mts` boots the built console, signs in and scans every
route with the full axe rule set. `AXE_THEME=all` reads all eight palettes in one
run. No rule is filtered and no route is skipped.

Outputs: [`axe-report.md`](axe-report.md) (the run), [`axe-per-route.md`](axe-per-route.md)
(before and after, per rule, per palette and per route), [`axe.json`](axe.json) and
one `axe-<theme>.json` per palette (the 0.1.46 nodes), and
[`axe-baseline-0.1.45.json`](axe-baseline-0.1.45.json) (the 0.1.45 nodes, measured
at `1e5ff81` with the same script and data). Start point:
[`density-after.md`](density-after.md).

| Rule | 0.1.45 nodes | 0.1.46 nodes | Fix at the source |
| --- | ---: | ---: | --- |
| `color-contrast` | 249 | 0 | a hue is no longer written on its own tint, tinted plates are opaque and drawn from the deep surface, and a disabled control greys its hue instead of fading below 4.5:1 |
| `label` | 140 | 0 | each field names itself with the label beside it |
| `select-name` | 78 | 0 | every select has an `aria-label`; 7 new catalog keys name the rest |
| `label-content-name-mismatch` | 73 | 0 | the name of a chart node or a physics button is the text it paints |
| `landmark-unique` | 64 | 0 | a layout column is no longer a second `<aside>`; the rail is the one landmark |
| `scrollable-region-focusable` | 40 | 0 | table scrollers take focus so the keyboard can scroll them |
| `nested-interactive` | 15 | 0 | the memory graph and the routing chart are groups, not images |
| `heading-order` | 8 | 0 | a section heading is an `h2` |
| **Total** | **667** | **0** | |

| Theme | 0.1.45 nodes | 0.1.46 nodes |
| --- | ---: | ---: |
| phosphor | 53 | 0 |
| paper | 75 | 0 |
| graphite | 70 | 0 |
| sand | 86 | 0 |
| nord | 134 | 0 |
| contrast | 70 | 0 |
| solarized | 99 | 0 |
| pastel | 80 | 0 |

Two rules in `src/index.css` carry the palette work, and both are structural, not
exceptions:

- a tinted plate (`bg-accent/15`, `bg-ok/10`, ...) is opaque and mixed from the
  deep surface, so nested plates stop compounding into mid grey;
- a hue written on its own tint (`bg-warn/15 text-warn`) takes the page ink. The
  chip keeps the tint, the border and the icon.

## Still open

- The 8-card and 20-row targets are reached on the Overview. Other routes are
  unchanged: `product` shows 10 rows, the rest fewer.
- The search filters the Overview lists and the tool-group table. Other views
  keep their own local filters and do not read `?q=` yet.
- The live instance still serves the 0.1.46 bundle until `npx wrangler deploy`
  runs with `CLOUDFLARE_API_TOKEN` (runbook section 27).

## What changed in the interface

- **Navigation** is 232 px wide with 30 px rows, 13 px labels. Labels are the
  short route names (`navShort.*`) and they are never clipped; the full name is
  the tooltip and the route title. 38 new catalog keys, Polish and English.
- **Card titles** are `h2` at 16 px, clamped to two lines. Observations and
  recommendations clamp to three lines with "Show more".
- **Tables** are 32 px rows with a sticky header and tabular numbers.
- **One entry animation**, 200 ms, off under `prefers-reduced-motion`; the
  scanlines live only in the route header, and the block cursor only in text
  fields.
- **Two radii**: 6 px on fields and buttons, 10 px on panels.
- **Route states**: one `RouteStates` component for empty, loading and error.
- **Command palette**: `Cmd/Ctrl+K` searches the 38 routes, `?` lists the
  shortcuts, `g` + a letter jumps, and the current route is written to
  `?view=` in the URL.
