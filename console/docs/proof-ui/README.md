# UI density proof — 0.1.45

What changed in the console look, what the numbers were before and after, and
what is still open. The run is repeatable:

```bash
cd console
npx tsx scripts/ui-density.mts          # after
npx tsx scripts/ui-density.mts --before # the same build with the old type tokens
```

`--before` repaints the twelve type tokens the console used before this work
(`--text-body: 20px` and so on) on the same bundle, so both numbers come from one
build and one browser. Files: [`density-before.md`](density-before.md),
[`density-after.md`](density-after.md), screenshots in `shots/`
(`overview-1440-nord-<before|after>.png`, `theme-<id>-1440-<before|after>.png`).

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
| Body paragraph | 16 px | **12 px** |
| Card title | 20 px | **13 px** |
| Navigation label | 13 px | 13 px |
| Navigation labels clipped | 0 of 38 | **0 of 38** |
| Overview page height | 3 196 px | **2 858 px** (−10.6 %) |
| Cards on the first screen | 5 | 5 |
| Table rows on the first screen | 10 | 10 |

The card and row numbers are unchanged on purpose: the first screen of Overview is
a KPI strip plus a wide executive summary, so the same blocks fill it. The gain is
pages per screen — the whole route is 338 px shorter — and text that no longer
reads as a headline.

## Keyboard, axe and colour

| Gate | Before | After |
| --- | ---: | ---: |
| Tab stops with a visible focus ring | 406 of 406 | **421 of 421** |
| axe violations on 38 routes | 48 | **45** |
| axe `color-contrast` nodes on Overview, all 8 themes | 0 | **0** |

The 8 theme rows run `axe.run` with `color-contrast` on the Overview page in
Phosphor, Paper, Graphite, Sand, Nord, Contrast, Solarized and Pastel. All eight
read zero.

## Still open

- **axe is not at zero.** 45 violations remain on 38 routes: `color-contrast` on
  eleven routes (mcp-fleet alone has 24 nodes), `label` and `select-name` on form
  fields, `landmark-unique` on routes that render a second navigation, and
  `scrollable-region-focusable` on scroll containers. Each one is listed per route
  in [`density-after.md`](density-after.md). The brief asks for zero, so this is
  the next pass, not a finished item.
- The 8-card and 20-row targets are not reached on Overview and on no route in the
  console. Ten rows is the most any table shows at 1440×900 today.
- Filters and tabs are not yet in the URL beyond `?view=`. The command palette
  (`Cmd/Ctrl+K`), `?` and `g` + a letter are in.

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
