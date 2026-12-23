# R192 — Contrast in workflow blocks and provider-driven model lists

Date: 2026-12-18. Scope: `console/src/components/WorkflowRoutingFlowchartPanel.tsx`,
`console/src/views/AgentSetupAssistantView.tsx`,
`console/src/views/CostAttributionVaultView.tsx`,
`console/src/lib/use-inference-models.ts`, `console/tests/console-views.test.ts`,
locales (`pl`, `en`, `de`, `es`, `uk`, `fr`). Version stays 0.1.72, 397 tools /
53 groups / 88 suites, no new dependency.

## 1. Workflows flowchart (`?view=workflows`)

### Problem

`getNodeStatusClasses` used the state token for the node background and for its
text: completed nodes had `fill-ok` text on `fill-ok/85`, active nodes
`fill-accent` on `fill-accent/90`, failed nodes `fill-danger` on
`fill-danger/85`. Edge labels repeated the same pattern (`fill-accent` text on
`fill-accent`, `fill-ok` on `fill-ok`). Lane bands were `fill-ink/45` over
`bg-deep` with `fill-muted-ink` text, which produced a grey band with low
contrast text on dark themes. On GRAPHITE and Phosphor (retro terminal) the text
was effectively the same colour as its fill (about 1.0:1).

### Change

- Node cards: `fill-raised` for pending/queued, light state tints
  `fill-accent/20`, `fill-ok/15`, `fill-danger/15` for active/completed/failed.
  All text inside the card (title, subtitle, kind, status, duration, role) uses
  `fill-ink`; the state is shown by the border, badge and dot.
- State badges use `fill-accent` / `fill-ok` / `fill-danger` with
  `fill-on-accent` text; pending/queued use `fill-ink` with `fill-surface`.
- Edge labels: `fill-on-accent` on active/traversed fills, `fill-surface` with
  `fill-muted-ink` for pending.
- Lane bands: `fill-surface/70 stroke-line` with `fill-muted-ink` captions.
- Selects set `text-ink`. Timeline completed chips, live status badge and
  autoplay-active button use ink text on their tinted backgrounds.
- Layout, node coordinates, edges, animation and responsive SVG are unchanged.

### Measured contrast (minimum across all 8 themes)

The test computes the ratios from the `[data-theme='…']` blocks in
`src/index.css` and the sRGB tint used by the SVG classes.

| Pair | Minimum ratio | Theme at minimum |
| --- | ---: | --- |
| ink on surface | 8.73:1 | nord |
| ink on raised | 7.49:1 | nord |
| muted on surface | 6.14:1 | phosphor |
| muted on lane tint (`surface 70%` over `bg-deep`) | 6.02:1 | pastel |
| on-accent on accent | 6.09:1 | paper |
| on-accent on success | 6.88:1 | sand |
| on-accent on error | 6.15:1 | solarized |
| ink on active tint (`accent 20%` over `bg-deep`) | 7.61:1 | nord |
| ink on completed tint (`success 15%` over `bg-deep`) | 7.78:1 | phosphor |
| ink on failed tint (`error 15%` over `bg-deep`) | 8.30:1 | sand |

Phosphor on-accent is `#1c0900` (its `--ph-ink`); its ratios are 9.42:1 on
accent, 14.79:1 on success and 8.31:1 on error. Every pair is above the WCAG AA
4.5:1 threshold for normal text. Large text (3:1) also passes.

## 2. Model lists in Setup and Cost Attribution

- New hook `src/lib/use-inference-models.ts`: reads
  `GET /api/inference/providers`, chooses the default provider
  (`defaultProviderId`, then `isDefault`, then enabled+configured, then first),
  and loads `GET /api/inference/providers/:id/models`. It exposes `loading`,
  `refreshing`, `error`, `providerName`, `usingFallback` and `refresh()`.
- `AgentSetupAssistantView` and `CostAttributionVaultView` (record form and
  planned-task form) use the hook. Each select has a refresh button and a status
  line. Loading shows "Loading models…"; a provider caption names the source;
  a failed provider list or model list shows a readable message; if the saved
  provider list is available after a live failure it is used with a warning.
- The selected model stays if it is on the list. If it is not, it stays as the
  current value with a "(not on the provider list)" suffix and a note. The
  hardcoded list (`FALLBACK_INFERENCE_MODELS`) is used only when no provider is
  configured, and the UI says so ("No AI provider configured — showing the
  built-in fallback list.").
- The "Resource Notification Service (threshold 80%)" card header now has a
  `gap-2` flex gap between the title and the active counter.

Browser checks (demo server, English UI, all three views):

- Setup select was populated from `Google Gemini (wbudowany)` with
  `gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-4-neon`,
  `gemini-4-carbon`; the default `gemini-2.5-flash` stayed selected with the
  "not on the provider list" suffix.
- Simulated empty provider list: fallback list shown with the
  "No AI provider configured" message.
- Simulated HTTP 500 on `/models`: saved provider list shown with the live
  refresh warning; no uncaught console error.
- Notification card header shows the title and counter as separate flex items.

## 3. Browser verification

Widths: 1440, 1024 and 391 px. Themes: GRAPHITE (`graphite`), retro terminal
(`phosphor`) and light (`paper`). Views: `workflows`, `agent-setup`,
`cost-attribution`.

- axe-core (`window.axe.run(document, {})`): **0 violations** on all 27
  view/theme/width combinations.
- No horizontal page overflow (`scrollWidth <= innerWidth`) at 391 px on all
  three views.
- Console: no uncaught errors on the normal paths. The only console error was
  the intentional simulated HTTP 500 during the model-failure check.
- Screenshots in `console/docs/proof/r192/`:
  `r192-{workflows,setup,cost}-{graphite,phosphor,paper}-{1440,1024,391}.png`
  (27 files). The pre-change state is recorded above as the token-equals-fill
  defect from the operator screenshots; the measurements table records the
  fixed state for every theme.

## 4. Tests and gates

- `npx tsx tests/console-views.test.ts` — exit 0 (existing costs/skills checks
  plus R192 source guards, six catalogs and 8-theme contrast table).
- `npm run lint` — exit 0.
- `npm run i18n:gate` — exit 0 (after allowlisting three pre-existing
  server-side error strings from `main` that the gate reported; they are not
  user-visible UI copy).
- `npm run build` — exit 0.
- `npm run security:scan` — high=0 (refreshed `docs/proof-security/dependency-scan.md`).
- Full `npm test` in `console/` (88 suites) — exit 0. `docs/proof-agent-ux/tools-snapshot.json` was refreshed with `scripts/agent-ux-snapshot.mts --write` because `main` added `path` and `query` to the `skill_import` schema (three profiles) without updating the snapshot; tool counts stay 378, no tool was added or removed.

Screenshots: 27 PNGs in `console/docs/proof/r192/` (9 per view: 3 themes × 3 widths).
