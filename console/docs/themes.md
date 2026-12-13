# Console themes

The console has eight themes. A theme is only a set of colour tokens; no view
names a colour, and no view carries a `dark:` variant. The choice lives in
Ustawienia → Motyw, is saved in `localStorage` under `theme.name`, and the boot
script applies it to `<html>` before the first paint, so no screen flashes the
default palette. The login screen and the error screens read the same attribute.

| Theme | Look | Default |
| --- | --- | --- |
| `phosphor` | Retro terminal: black glass, orange phosphor, scanlines | yes |
| `paper` | Light and minimal: white cards, ink text | |
| `graphite` | Dark grey with a cool blue accent | |
| `sand` | Warm beige and brown, easy in daylight | |
| `nord` | Cold blue-grey in the northern style | |
| `contrast` | Black and white with vivid signals; for weak eyesight | |
| `solarized` | Solarized Light: cream paper, teal ink | |
| `pastel` | Soft rose and violet, muted contrast | |

## The eleven tokens

Every theme defines exactly these, plus a `color-scheme` (`dark` or `light`):

| Token | Used for |
| --- | --- |
| `--bg` | Page background |
| `--surface` | Cards, panels, the sidebar plate |
| `--surface-2` | A raised plate inside a panel |
| `--border` | Normal border and divider |
| `--border-strong` | Border on hover and focus |
| `--text` | Primary text |
| `--muted` | Secondary text and metadata |
| `--accent` | Primary accent: active tab, primary button, links |
| `--accent-2` | Second accent: secondary series and badges |
| `--success` | Success text, bars and series |
| `--warn` | Warning text, bars and series |
| `--error` | Error text, bars and series |
| `--code` | Code and preformatted text |

`--chart-1` … `--chart-6` are aliases of accent, second accent, success, warning,
error and code, so a chart series follows the theme without naming a colour.

## Add a theme in four steps

1. Add one block to `console/src/index.css`, next to the other themes:

   ```css
   [data-theme='ocean'] {
     color-scheme: dark;
     --bg: #071a24;
     --bg-deep: #05141c;
     --surface: #0b2430;
     --surface-2: #102e3d;
     --border: #1d4256;
     --border-strong: #2a5a73;
     --text: #e6f6ff;
     --muted: #a8c6d4;
     --accent: #5fd0ff;
     --accent-2: #9fb8ff;
     --success: #7ce8b0;
     --warn: #f6d27a;
     --error: #ff9a9a;
     --code: #cfeaff;
   }
   ```

2. Add the same id, a short English name, a one-line description and four
   preview swatches to `THEMES` in `console/src/lib/theme.ts`.
3. Run `npm test` in `console/`. Suite 81 reads the CSS, checks that every token
   exists and that every contrast pair clears its threshold, and fails with the
   theme name and the pair when one does not. Fix the colours, not the test.
4. Add the theme to the table at the top of this document.

Nothing else changes: the utility palette, the charts, the login screen and the
error screens read the tokens.

## Contrast

Measured from the tokens in `src/index.css`; suite 81 fails when any value drops
below its threshold. Required: text on background and muted text on surface at
least 4.5:1, accent on background at least 4.5:1 (text) and on surface at least
3:1 (interface).

| Theme | text / bg | muted / surface | accent / bg | accent / surface |
| --- | --- | --- | --- | --- |
| phosphor | 10.52 | 6.14 | 9.36 | 8.66 |
| paper | 15.96 | 7.11 | 6.09 | 6.64 |
| graphite | 15.30 | 7.28 | 9.48 | 8.51 |
| sand | 11.91 | 6.80 | 5.73 | 6.41 |
| nord | 10.84 | 6.94 | 7.30 | 5.88 |
| contrast | 21.00 | 16.16 | 16.57 | 15.62 |
| solarized | 12.05 | 6.24 | 6.53 | 5.75 |
| pastel | 12.33 | 6.34 | 6.99 | 7.49 |

## Regression guard

Suite 82 stops a colour from creeping back into a view. It reads every
`.ts` and `.tsx` file under `src/` line by line and fails with `file:line`, the
rule and the line itself when it finds:

| Rule | Example it rejects | Use instead |
| --- | --- | --- |
| `dark-variant` | `dark:bg-surface` | one theme-aware class |
| `palette-colour` | `bg-white`, `text-slate-500`, `border-zinc-400`, `bg-zinc-900` | `bg-surface`, `text-muted-ink`, `border-line`, `bg-raised` |
| `literal-colour` | `bg-[#111827]`, `text-[#ff0000]` | a token class or `var(--bg)` |
| `chart-colour` | `#3b82f6`, `rgb(59,130,246)`, `hsl(...)` | `var(--chart-1)` … `var(--chart-6)` |

The semantic names are `bg`, `surface`, `raised`, `line`, `line-strong`, `ink`,
`muted-ink`, `accent`, `accent-2`, `accent-soft`, `ok`, `ok-soft`, `warn`,
`warn-soft`, `danger`, `danger-soft`, `on-accent` and `code`. The token block in
`src/index.css` is where a colour value belongs; the guard does not scan CSS.

The test also feeds the guard three deliberately bad virtual files (a `dark:`
variant, a palette shade and a hard-coded chart colour) and prints each hit. If
the guard stops catching them, the suite fails before it reaches the real tree.

Exceptions live in `THEME_GUARD_EXCEPTIONS` in
`tests/self-improvement.test.ts`: a path, a line marker, a rule and a written
reason. There is one entry — the preview swatches in `src/lib/theme.ts`, which
must show another theme's colours before that theme is selected. Add an entry
only when no token can express the value, and keep it to one line.

### When the guard is red

1. Read the reported `file:line`. The message names the rule and quotes the line.
2. Replace the colour with the semantic class from the table, or use
   `var(--chart-N)` for a chart series.
3. If the value truly cannot be a token, add one narrow exception with a reason.
   Do not widen the regex or silence the rule.
4. Run `npm test`; suite 82 must print its three `theme guard rejects …` lines
   and then pass on the clean tree.

## Proof

`console/docs/proof-themes/` holds a screenshot of every theme on three routes
(Przegląd, Przestrzeń i Zadania, Mapa Ciepła D3) at 1440 px, plus pastel at
375 px. `heatmap-375-*.png`, `heatmap-414-paper.png`, `heatmap-600-paper.png` and
`heatmap-730-*.png` show the D3 matrix after 0.1.33 at each narrow width, and
`heatmap-1440-*.png` keeps the wide layout: no sideways scroll, 11 px labels. `theme-cycle.json` records the axe result and the horizontal-overflow
check for each theme, taken on the running console.
