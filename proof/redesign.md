# Redesign

## Step 4: states, accessibility and evidence

### The states nobody looks at

| State | What a reader sees |
| --- | --- |
| A URL that does not exist | `/no-such-page` renders the 404: the error line, two buttons, and links to the tool catalogue, the install steps and the questions |
| JavaScript is off | `index.html` carries the promise, the four numbers and four links that work: repository, console, docs, sitemap |
| A webfont does not arrive | `Jost Fallback`, `Serif Fallback` and `Mono Fallback` take over with matched `size-adjust` and ascent/descent, so the text does not restack |
| A screenshot does not load | the figure keeps its box (`aspect-ratio`, `width`, `height`) and says `screenshot not loaded · 2880 × 1800`; nothing below it moves |

### Keyboard and reading

| Check | Result |
| --- | --- |
| Skip link | `Skip to content` is the first stop and points at `#main` |
| Tab pass, 60 stops on the home page | every stop visible, every stop with a focus ring, none off screen |
| Focus trap in the menu, the folds or `<details>` | none; Escape closes the menu and returns focus to its button |
| Heading order | one H1 first, then H2, then H3; no skip on `/` and none on `/no-such-page` |
| Figure names for a reader | all 7 figures resolve their `aria-labelledby` to a `<title>` and a `<desc>` |

### Metadata

| Item | Value |
| --- | --- |
| `og:image` | `/og-image.png`, written by `scripts/og-image.mjs` from the hero capture, 1200 × 630, 79 kB |
| `twitter:card` | `summary_large_image`, same image |
| `theme-color` | `#050b0d`, the body background (`rgb(5, 11, 13)`) |
| `robots.txt`, `sitemap.xml` | written by `scripts/site-files.mjs` at build time from one URL |
| canonical | `https://mcp-aio.freebuff.site/` |

### Weight, as a gate

`scripts/check-budget.mjs` runs at the end of `bun run build`. It fails the
build, so the upload cannot happen, when the page passes a limit.

| Measure | Budget | Measured |
| --- | --- | --- |
| HTML + CSS + JS, gzip | 180 kB | 113.3 kB (HTML 1.7, CSS 7.1, JS 104.5) |
| Largest image | 250 kB | 159.9 kB (`console-overview-1920.webp`) |
| All images | 1.2 MB | 744.6 kB in 11 files |

`lighthouserc.json` checks two routes, `/` and `/no-such-page`, against
performance 95, accessibility 100, best practices 100 and SEO 100.

### Measured

| Measure | Home | 404 |
| --- | --- | --- |
| axe (WCAG 2.1 A/AA + best practice) | 0 | 0 |
| Console errors | 0 | 0 |
| Page height, 375 / 768 / 1440 / 2560 px | 38 236 / 32 445 / 26 857 / 26 857 | — |
| Horizontal scroll | none at any of the four widths | — |

## Step 3: diagrams, charts and images

| Figure | File | Data |
| --- | --- | --- |
| How the agent works | `src/components/diagrams/AgentLoop.tsx` | the loop a session follows |
| One connection, 47 groups | `src/components/diagrams/OneServer.tsx` | 7 profiles, 357 tools |
| Consent and trail | `src/components/diagrams/ConsentTrace.tsx` | request, policy, action, receipt |
| Schema weight per profile | `src/components/charts/Bars.tsx` | 86 403 / 7 908 / 840 tokens |
| Groups by tools per group | `src/components/charts/Bars.tsx` | 8 / 27 / 9 / 2 / 1 = 47 |
| Keys in each catalogue | `src/components/charts/Bars.tsx` | 3 022 pl, 3 022 en |
| Suites, one dot each | `src/components/charts/Bars.tsx` | 83 |

Smallest text inside a figure at 375 px: 12.0 px. The hero loads 640 px on a
phone and 1280 px at 1440. Lighthouse run 49141192192 on `06c1622`:
performance 97, accessibility 100, best practices 100, SEO 100.

## Step 2: narrative and section layouts

| Measure | Step 1 | Step 2 |
| --- | --- | --- |
| Sections | 20 | 14 |
| Page height at 1440 px | 38 342 px | 23 732 px |
| Page height at 375 px | 71 810 px | 38 966 px |

## Step 1: the foundation

| Measure | Before | After |
| --- | --- | --- |
| Page height at 1440 px | 28 595 px | 38 342 px |
| Unique H2 font sizes | 3 | 1 per width: 56, 44, 32 px |
| Colour values in the stylesheet | 45 | 18 |
| Neighbouring sections with the same rhythm step | 19 of 19 | 0 of 19 |
| Motion | 15 looping animations | one 400 ms entrance, no loops |

## What is next, if someone picks this up

- There are no new 2x screenshots in the Retro terminal theme. The console
  sources are not in this workspace, so the shots are the captures the
  repository already carries, scaled by the build.
- The page is one route plus the 404. A second real page would need its own
  `lighthouserc.json` URL and its own line in `site-files.mjs`.
