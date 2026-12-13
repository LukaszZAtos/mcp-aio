# Redesign, step 1: the foundation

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

The page grew by 34% at 1440 px and by 33% at 375 px. The growth is the new
rhythm (up to 240 px above and below a section instead of 96), the larger body
text and the card padding that follows a 24 px gutter. No copy changed.

## Gates at the time of the report

| Check | Result |
| --- | --- |
| `bun run typecheck` | 0 |
| `bun run check:facts` | 0 — 0.1.43, 357 tools in 47 groups, 83 suites, 7 profiles |
| `bun run build` | 0 |
| `bun run check:images` | 3 references, all present |
| Live 375 / 768 / 1440 / 2560 | no horizontal scroll at any width |
| Section padding on the live page | 240/96/160/240/96/240/160/96/160/96/240/160/96/160/96/240/160/240/96/160 px |
| Console errors on the live page | 0 |
| Images on the live page | 3 of 3 loaded (2880, 1280, 1280 px), none hidden |
| axe (WCAG 2.1 A/AA + best practice) | 0 violations |
| `prefers-reduced-motion` | entrance 0.01 ms, 0 looping animations, content visible |
| Lighthouse CI | run 13 (commit `fa2bc88`): Performance 95, Accessibility 100, Best practices 100, SEO 100 — pass, exactly at the threshold |

Lighthouse is at the floor for Performance: FCP 1.1 s, LCP 1.2 s, TBT 0 ms,
CLS 0.007. The audits that give back the most are `render-blocking-resources`,
`unused-javascript` and `uses-responsive-images` (one 2880 px capture served at
1440), which belong to the image and loading work in a later step.
