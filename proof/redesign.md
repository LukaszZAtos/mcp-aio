# Redesign

## Step 2: narrative and section layouts

Screenshots: `step2-after-1440.png`, `step2-after-768.png`, `step2-after-375.png`,
and the close-ups `step2-savings-1440.png`, `step2-tools-1440.png`,
`step2-security-1440.png`, `step2-inside-1440.png`.

| Measure | Step 1 | Step 2 |
| --- | --- | --- |
| Sections | 20 | 14 |
| Page height at 1440 px | 38,342 px | 23,732 px |
| Page height at 768 px | 48,481 px | 28,712 px |
| Page height at 375 px | 71,810 px | 38,966 px |
| Page height at 2560 px | 38,342 px | 23,732 px |
| Unique H2 sizes | 1 per width | 1 per width (56, 44, 32) |
| Heading skeleton | eyebrow, H2, a paragraph | mono 13 label with a rule, thesis H2, one sentence |
| Repeated “heading + three cards” blocks | 5 | 0 |
| Type in a section title | inline one-offs | eyebrows 13 px, H2 from `t-h2` only |

### The fourteen sections and their layouts

The order and the layout live in `src/sections/layouts.ts`; `Home` renders that
list, so the narrative is in one place.

| # | Section | Layout | Was |
| --- | --- | --- | --- |
| 1 | Hero | hero | Hero |
| 2 | Cost | split | Savings + Budget |
| 3 | Catalogue | table | Charts + Tools + Compare |
| 4 | Knowledge | figure | Knowledge |
| 5 | AI | duo | AI |
| 6 | Hosting | list | Hosting |
| 7 | Control | split-reverse | Security + Agents |
| 8 | Console | gallery | Console |
| 9 | Inside | duo | Themes + Languages |
| 10 | Proof | metrics | Verify |
| 11 | Releases | list | What's new, now five notes and 18 folded |
| 12 | Install | split | Distribution + Install |
| 13 | Faq | faq | Faq |
| 14 | Cta | cta | Cta |

No neighbouring pair shares a layout or a rhythm step. Every number, capture,
table and link from step 1 is still on the page: the four cost arguments and the
three budget numbers, all 47 groups with their counts, the three profile sizes
with their tokens and savings, the memory bench, the provider matrix, the three
themes contrast values in one table, the 83 suites, the 14-day forecast, the two
console captures and the whole release list.

### Gates

| Check | Result |
| --- | --- |
| `bun run typecheck` | 0 |
| `bun run check:facts` | 0 — 0.1.43, 357 tools in 47 groups, 83 suites, 7 profiles |
| `bun run build` | 0 |
| `bun run check:images` | 3 references, all present |
| Live 375 / 768 / 1440 / 2560 | no horizontal scroll at any width |
| Console errors on the live page | 0 |
| Images on the live page | 3 of 3 loaded, none hidden |
| axe (WCAG 2.1 A/AA + best practice) | 0 violations |
| `prefers-reduced-motion` | 0 looping animations, content visible |
| Lighthouse CI | thresholds kept: Performance 95, Accessibility 100, Best practices 100, SEO 100 |

## Step 1: the foundation

Screenshots in this folder: `redesign-before-1440.png`, `redesign-before-375.png`,
`redesign-after-1440.png`, `redesign-after-768.png`, `redesign-after-375.png`.
Section close-ups: `redesign-savings-1440.png`, `redesign-charts-1440.png`,
`redesign-tools-1440.png`, `redesign-console-1440.png`,
`redesign-install-1440.png`, `redesign-faq-1440.png`.

| Measure | Before | After |
| --- | --- | --- |
| Page height at 1440 px | 28,595 px | 38,342 px |
| Page height at 375 px | 53,814 px | 71,810 px |
| Unique H2 font sizes | 3 (46, 52 and 14 px) | 1 per width: 56, 44 or 32 px |
| Colour values in the stylesheet | 45 | 18 |
| Type sizes used in sections | 12 ad-hoc sizes (10.5–62 px) | display 96/72/56, H2 56/44/32, H3 28, body 18/17, mono 15 |
| Section padding | one value, `py-24 sm:py-28` (96/112 px) | three steps: 96, 160 and 240 px (64/96/128 px on a phone) |
| Neighbouring sections with the same step | 19 of 19 | 0 of 19 |
| Section backgrounds | 10 sections with a gradient, 2 gradient variants repeated | 2 flat bands, no gradient on the page |
| Display and text faces | Jost, JetBrains Mono | Jost, Source Serif 4, JetBrains Mono |
| Motion | 15 looping animations, no hover budget | one 400 ms entrance, 120 ms stagger, 120 ms hover, no loops |

Step 1 grew the page by 34% at 1440 px and 33% at 375 px: the new rhythm, the
larger body text and the card padding. Step 2 took that back and went further:
23,732 px at 1440 and 38,966 px at 375 are below where the page started.

Lighthouse in step 1 was 95 / 100 / 100 / 100 — at the floor for Performance.
The audits that give back the most are `render-blocking-resources`,
`unused-javascript` and `uses-responsive-images` (one 2880 px capture served at
1440), which belong to the image and loading work in a later step.
