# Design system

The page is one page with 14 sections, built on one scale, one rhythm, one
palette, one grid and one kind of motion. Every value lives in
`src/styles.css`; a section uses the classes there and adds no size, colour or
spacing of its own. The narrative order and the layout of each section live in
`src/sections/layouts.ts`.

## Why this pair

Jost is geometric and technical — it belongs above a console. Source Serif 4 is
a text serif with a large x-height, so the two faces are clearly different at a
glance and the long technical paragraphs stay comfortable at 17–18 px.

| Face | Role | Weights | File |
| --- | --- | --- | --- |
| Jost | display, H1, H2, H3 | 400, 500, 600 | `jost-latin.woff2`, `jost-latin-ext.woff2` |
| Source Serif 4 | body text | 400, 600 | `source-serif-4-latin.woff2`, `source-serif-4-latin-ext.woff2`, optical size 8–60 |
| JetBrains Mono | code, labels, data | 400, 500 | `jetbrains-mono-latin.woff2`, `jetbrains-mono-latin-ext.woff2` |
| Jost Fallback, Serif Fallback, Mono Fallback | the same three roles when a webfont does not arrive | — | `@font-face` in `src/styles.css`, `size-adjust` and ascent/descent set to the real faces |

`scripts/fetch-fonts.mjs` fetches all six WOFF2 files from Google Fonts into
`public/fonts/` at build time and checks each one by SHA-256. Each family
declares a `latin` and a `latin-ext` `@font-face` with the same family name and
weight range in `src/styles.css`, and the browser loads only the subsets the
page text needs. Polish diacritics (ą, ć, ę, ł, ń, ś, ź, ż and ó) use the same
three families as the rest of the text; German, Spanish and French letters are
in `latin`; Ukrainian Cyrillic keeps the system fallback.

## Type scale

| Step | Size | Line height | Tracking | Face | Class |
| --- | --- | --- | --- | --- | --- |
| Display | 96 / 72 / 56 px | 1.05 | −0.03em | Jost | `t-display` |
| H2 | 56 / 44 / 32 px | 1.08 | −0.03em | Jost | `t-h2` |
| H3 | 28 px | 1.2 | −0.02em | Jost 500 | `t-h3` |
| Body | 18 px | 1.55 | 0 | Source Serif 4 | `t-body` |
| Body small | 17 px | 1.55 | 0 | Source Serif 4 | `t-body-sm` |
| Mono | 15 px | 1.5 | 0.01em | JetBrains Mono | `t-mono` |
| Section label | 13 px | 1.4 | 0.14em, uppercase | JetBrains Mono | `Eyebrow` |

The sizes are variables: `--type-display`, `--type-h2`, `--type-h3`,
`--type-body`, `--type-body-sm`, `--type-mono`, `--leading-display`,
`--leading-body`, `--tracking-display`. The three display steps and the three H2
steps come from the same variable at three widths, so an H2 is never any size
but 32, 44 or 56 px. A card title is not a new size: it is body text at weight
600.

## One heading skeleton

Every section opens the same way, from `SectionHeading`: a mono 13 px uppercase
label with one 32 px rule in front of it, the thesis as the section's only H2,
and one sentence of at most 90 characters. No section writes an intro paragraph
before its content. The page has one H1, the footer column titles are H2, and no
level is skipped on `/` or on the 404.

## Rhythm and layouts

Three section heights, above and below: `rhythm-short` 96 px, `rhythm-mid`
160 px, `rhythm-tall` 240 px. On a phone (under 768 px) the same steps scale to
32, 56 and 80 px, so the fourteen sections come to about 38 000 px at 375 px. No
two neighbours share a step, and no two neighbours share a layout.

| # | Section | Layout | Rhythm | Why |
| --- | --- | --- | --- | --- |
| 1 | Hero | hero | tall | the opening statement needs air above and below |
| 2 | Cost (savings + budget) | split | short | four arguments on the left, the measured numbers on the right |
| 3 | Catalogue (charts + tools + profiles) | table | tall | one table carries 47 groups, their counts and the three profile sizes |
| 4 | Knowledge | figure | mid | the search bench drawn large, four properties at its side |
| 5 | AI | duo | short | providers and the keyless calls answer each other |
| 6 | Hosting | list | mid | three wide rows on a rule, no cards |
| 7 | Control (security + agents) | split-reverse | tall | the fleet on the left, the six rules on the right |
| 8 | Console | gallery | mid | four real captures in two rows, the command above them |
| 9 | Inside (themes + languages) | duo | short | two equal columns of stored colour and stored words |
| 10 | Proof | metrics | mid | three counted numbers over the claims and the limits |
| 11 | Releases | list | short | five notes in full, eighteen behind one click |
| 12 | Install (distribution + quickstart) | split | tall | three ways in, then three steps to a registered server |
| 13 | Faq | faq | mid | ten questions folded into one column |
| 14 | Cta | cta | short | one panel and two buttons |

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
alternating. There is no gradient anywhere on the page. `theme-color` is
`#050b0d`, the page colour, so a phone browser paints the same tone.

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

## Keyboard and reading

The first Tab stop is `Skip to content`, which jumps to `#main`. Focus is 2 px of
`--color-brand-text` with a 2 px offset on every focusable element, so 60 Tab
stops on the home page all show a ring. The mobile menu closes on Escape and
returns focus to its button. The folds (`src/components/Fold.tsx`) and the
release list use `<details>`, which the browser already gives a summary, a focus
ring and no trap.

Every figure is an SVG with `role="img"` and `aria-labelledby` pointing at its
`<title>` and `<desc>`, so a reader hears the name and the sentence, not the
shapes.

## States

| State | What happens |
| --- | --- |
| A URL that does not exist | `src/pages/NotFound.tsx` keeps the title, the two buttons and adds three section links |
| JavaScript is off | the `noscript` block in `index.html` carries the promise, the four numbers and four links that work |
| A webfont does not arrive | the fallback `@font-face` faces keep the widths and heights, so nothing restacks |
| A screenshot does not load | `Shot` keeps the box (`aspect-ratio` from `width` and `height`) and shows `screenshot not loaded` |

## Head and sharing

`index.html` carries the canonical link, the Open Graph and Twitter tags, and
the preload of the hero WebP with `imagesrcset`. The sharing card is
`/og-image.png`, 1200 × 630 and 107.7 kB, written from the hero capture by
`scripts/og-image.mjs` during the build. `scripts/site-files.mjs` writes
`robots.txt` and `sitemap.xml` from the same URL.

## Figures, charts and images

Every figure on the page is code, not a picture: three diagrams and four bar
charts are inline SVG with real values, a `<title>`, a `<desc>` and
`role="img"`. All text inside them is `<text>`, at 30–34 units in a 720 unit
box, which is 12 px or more once a 375 px screen scales it. Paths draw once, in
about 800 ms, when the figure first reaches the viewport, and nothing moves
under `prefers-reduced-motion: reduce`. The hook is
`src/components/diagrams/useDraw.ts`.

| Figure | Component | Data | Source |
| --- | --- | --- | --- |
| How the agent works | `src/components/diagrams/AgentLoop.tsx` | the loop a session follows | `src/facts.ts`, `docs/` |
| One connection, 53 groups | `src/components/diagrams/OneServer.tsx` | 7 profiles, 400 tools, 53 groups | `src/profile-data.ts`, `src/facts.ts` |
| Consent and trail | `src/components/diagrams/ConsentTrace.tsx` | request, policy, action, receipt | consent gate, receipts |
| Schema weight per profile | `src/components/charts/Bars.tsx` (`log`) | 86 403 / 7 908 / 840 tokens | `src/facts.ts`, `tools/list` at 852fd7f |
| Groups by tools per group | `src/components/charts/Bars.tsx` | 8 / 27 / 9 / 2 / 1 = 47 | `src/chart-data.ts` |
| Keys in each catalogue | `src/components/charts/Bars.tsx` | 3 022 pl, 3 022 en | `console/src/lib/locales/pl.ts`, `console/src/lib/locales/en.ts` |
| Suites, one dot each | `src/components/charts/Bars.tsx` (`SuiteMatrix`) | 83 | console suite count |

Under each chart sits the same numbers as a table, with the file and commit they
came from. There is no chart library; `Bars` is about 120 lines.

Five captures of console 0.1.49 live in `public/images/` as committed PNGs: the
Overview, the catalogue, the MCP fleet, the coordination hub and the Dojo. Each
one was taken from the built console on 14 December 2026, at 1440 × 900 with
`deviceScaleFactor: 2`, so the file is 2880 × 1800, in the phosphor theme with
demo data and the Polish interface. `scripts/responsive-images.mjs` writes WebP
steps at 640, 960, 1280 and 1920 px for the hero, and 640 and 1280 for the other
four, and `Shot` renders them as `srcset` + `sizes`. The capture PNGs are build
inputs: `scripts/postbuild.mjs` drops them from `dist`, so the page and the
upload carry WebP only. The hero capture is preloaded with `imagesrcset` and
`fetchpriority="high"`; every other figure is `loading="lazy"` and
`decoding="async"`.

On a phone, three long tables (themes, keys, five releases) sit behind one
closed summary each, from `src/components/Fold.tsx`; from 640 px up they render
as before, with no wrapper.

## Size, as a gate

`scripts/check-budget.mjs` runs at the end of `bun run build`, so a build that
passes is a build that fits. HTML, CSS and JS together may take 180 kB gzip; one
image may take 250 kB; all images together 1.2 MB. Today: 113.7 kB gzip and
1042 kB in 13 images. `lighthouserc.json` holds performance 95, accessibility
100, best practices 100 and SEO 100 for `/` and for `/no-such-page`.

## What is next, if someone picks this up

- The page is one route plus the 404. A second page needs a second URL in
  `lighthouserc.json` and in `scripts/site-files.mjs`.
