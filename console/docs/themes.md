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

## Proof

`console/docs/proof-themes/` holds a screenshot of every theme on three routes
(Przegląd, Przestrzeń i Zadania, Mapa Ciepła D3) at 1440 px, plus pastel at
375 px. `theme-cycle.json` records the axe result and the horizontal-overflow
check for each theme, taken on the running console.
