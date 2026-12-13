# Design system

The page is one page with 20 sections, built on one scale, one rhythm, one
palette, one grid and one kind of motion. Every value lives in
`src/styles.css`; a section uses the classes there and adds no size, colour or
spacing of its own.

## Why this pair

Jost is geometric and technical — it belongs above a console. Source Serif 4 is
a text serif with a large x-height, so the two faces are clearly different at a
glance and the long technical paragraphs stay comfortable at 17–18 px.

| Face | Role | Weights | File |
| --- | --- | --- | --- |
| Jost | display, H1, H2, H3 | 400, 500, 600 | Google Fonts |
| Source Serif 4 | body text | 400, 600 | Google Fonts, optical size 8–60 |
| JetBrains Mono | code, labels, data | 400, 500 | Google Fonts |

## Type scale

| Step | Size | Line height | Tracking | Face | Class |
| --- | --- | --- | --- | --- | --- |
| Display | 96 / 72 / 56 px | 1.05 | −0.03em | Jost | `t-display` |
| H2 | 56 / 44 / 32 px | 1.08 | −0.03em | Jost | `t-h2` |
| H3 | 28 px | 1.2 | −0.02em | Jost 500 | `t-h3` |
| Body | 18 px | 1.55 | 0 | Source Serif 4 | `t-body` |
| Body small | 17 px | 1.55 | 0 | Source Serif 4 | `t-body-sm` |
| Mono | 15 px | 1.5 | 0.01em | JetBrains Mono | `t-mono` |

The sizes are variables: `--type-display`, `--type-h2`, `--type-h3`,
`--type-body`, `--type-body-sm`, `--type-mono`, `--leading-display`,
`--leading-body`, `--tracking-display`. The three display steps and the three H2
steps come from the same variable at three widths, so an H2 is never any size
but 32, 44 or 56 px. A card title is not a new size: it is body text at weight
600.

## Rhythm

Three section heights, above and below: `rhythm-short` 96 px, `rhythm-mid`
160 px, `rhythm-tall` 240 px. On a phone (under 768 px) the same three steps
scale to 64, 96 and 128 px, so a section still fits twice on the screen. No two
neighbours share a step.

| # | Section | Rhythm | Why |
| --- | --- | --- | --- |
| 1 | Hero | tall | the opening statement needs air above and below |
| 2 | Savings | short | four cards read as one block after the hero |
| 3 | Charts | mid | the drawn numbers need room, not a break |
| 4 | Tools | tall | the catalogue is the longest list on the page |
| 5 | Compare | short | one table, one thought |
| 6 | Knowledge | tall | two headings and a benchmark table |
| 7 | Budget | mid | two panels and three numbers |
| 8 | AI | short | two panels, no scroll |
| 9 | Hosting | mid | three tracks of equal weight |
| 10 | Security | short | a dense grid of guarantees |
| 11 | Console | tall | captures want a wide margin |
| 12 | Agents | mid | a split layout |
| 13 | Themes | short | eight small swatch cards |
| 14 | Languages | mid | numbers and a progress bar |
| 15 | Distribution | short | three commands |
| 16 | Verify | tall | the proof is the hinge of the page |
| 17 | WhatsNew | mid | a list and a sidebar |
| 18 | Install | tall | the three steps are the end of the argument |
| 19 | Faq | short | short answers |
| 20 | Cta | mid | the close, with a panel inside |

## Palette

Closed. A colour that is not on this list is not used.

| Name | Variable | Value | Use |
| --- | --- | --- | --- |
| page | `--color-page` | `#050b0d` | the page, code wells, one of two section bands |
| panel | `--color-panel` | `#0a1315` | the other section band, the popover |
| raised | `--color-raised` | `#142427` | cards, the closing panel |
| accent (phosphor) | `--color-brand` | `#ff9f2e` | the call to action, rules, bars |
| accent text | `--color-brand-text` | `#ffb865` | accent text on a dark surface (AA) |
| on accent | `--color-on-brand` | `#1a0d00` | text on the accent |
| support (amber) | `--color-amber` | `#ffd166` | the second chart tier, presses |
| proof (green) | `--color-proof` | `#3ddc97` | what a test or a check shows |
| warning | `--color-warn` | `#ff8f7a` | limits and errors |
| text | `--color-fg` | `#edf4f1` | body headings |
| soft text | `--color-soft` | `#c9d4d1` | long paragraphs |
| muted text | `--color-muted` | `#9fb1ad` | secondary copy |
| faint text | `--color-faint` | `#7c8f8b` | labels and sources |
| line | `--color-line` | `rgb(255 214 170 / 0.1)` | hairlines |
| strong line | `--color-line-strong` | `rgb(255 214 170 / 0.18)` | card edges |

Two section backgrounds for the whole page: `band-page` and `band-panel`,
alternating. There is no gradient anywhere on the page.

## Grid

Twelve columns, 1280 px maximum, a 24 px gutter and margins of 24 px (phone),
48 px (tablet) and 80 px (desktop). `Container` renders `grid-frame`; every
direct child spans all twelve columns and a section narrows one with
`col-span-6` or `lg:col-span-7`. Card gaps are 24 px, the same as the gutter.

## Motion

- A section enters once, on its first time in the viewport: 400 ms, 16 px up,
  `enter`.
- Children follow in steps of 120 ms, never more than three steps.
- Hover and focus change in 120 ms.
- Numbers count from zero once, 800 ms.
- All of it is off under `prefers-reduced-motion: reduce`.
- No animation loops. No parallax.
