# R381 — console accessibility completion (keyboard, axe, links, widths)

Console 0.1.73. No new dependency, no version bump, no publish, tag or force push, and no gate threshold change. The root site initial-JS limit stays **102,400 B**.

## 1. ListState: the four local-section exceptions

`console/tests/console-views.test.ts` still keeps the 51-view inventory and the existing guard (47 of 51 use `ListState`; the exact four local-section views stay without it; each keeps `role="status"`, `role="alert"` and retry). R381 read each view and added a reason comment at the view plus a guard assertion that the comment exists. The guard was not weakened or deleted.

| View | Outcome | Why the local sections stay |
| --- | --- | --- |
| `ConsentsView.tsx` | Kept local exception; reason comment; decision dialog now uses `useModalFocus` | Owns separate loading, disabled, filtered-empty and error sections with their own headings, help and actions; `ListState` is one list card and cannot carry those distinct states |
| `DeliveriesView.tsx` | Kept local exception; reason comment; replay dialog now uses `useModalFocus` | Owns separate loading, replay-disabled, filtered-empty and error sections with their own headings, help and actions |
| `DiscoveryView.tsx` | Kept local exception; reason comment | Owns separate loading, error, empty and raw-JSON sections with their own headings, help and actions |
| `FeedbackView.tsx` | Kept local exception; reason comment; quarantine dialog now uses `useModalFocus` | Owns separate loading, review-disabled, filtered-empty and error sections with their own headings, help and actions |

Coverage remains **47/51**. All four views keep their local `role="status"` / `role="alert"` sections and retry actions. Guard extended in `console/tests/console-views.test.ts` to assert each exception carries a `ListState exception:` comment and that the dialog-focus and table-keyboard helpers exist and behave; the suite count stays **88**.

## 2. Keyboard

- **Dialogs:** new `console/src/lib/modal-focus.ts` (`useModalFocus`) moves focus into the dialog, traps `Tab`/`Shift+Tab`, closes on `Escape` and returns focus to the opener. It is applied to the previously uncovered `aria-modal` dialogs: `SkillBuilderModal`, `AgentProfiler` cost estimator, `McpJsonRpcTelemetryDrawer`, `SessionReportExportModal`, `McpFleetAuditExportModal`, `AgentStateSyncBar` drawer, `TechnicalEvidenceModal`, and the Consents, Deliveries and Feedback decision dialogs. `SettingsModal` and `CommandPalette` keep their existing focus traps and focus return.
- **Tables:** new `console/src/lib/table-keyboard.ts`, installed once from `App.tsx`. Each `<table>` row set gets one roving `Tab` stop; `ArrowUp`/`ArrowDown`/`Home`/`End` move between visible rows; `Enter`/`Space` on a focused row activates its first action control. Buttons and links inside rows keep their native `Tab`/`Enter`/`Space` behaviour. Inputs, selects and text areas keep their arrow keys.
- **Browser check (`scripts/r381-a11y-check.mts`):** Settings dialog opened from the header took focus inside, stayed inside through 24 `Tab` presses and `Shift+Tab`, closed on `Escape`, and returned focus to the opener (`Console settings`). Table arrow navigation passed on all **10** audited routes with data rows (`overview`, `memory-fusion`, `costs`, `orchestrator`, `approvals`, `skills-evals`, `cost-attribution`, `agent-efficiency`, `mcp-fleet`, `skill-matrix`; **75** rows): `ArrowDown` moved to the next row and `ArrowUp` moved back on every route.
- Existing keyboard checks in `console/tests/command-palette.test.ts`, `console/tests/console-find.test.ts` and `console/tests/console-views.test.ts` stay green in the full `npm test` run.

## 3. Axe: all eight themes

`npx tsx scripts/r381-a11y-check.mts` boots the built console in production demo mode, signs in, opens the console in each theme with `document.documentElement.dataset.theme` set, and runs the full axe engine (no rule filtering) on **21 routes**: the four touched views plus the views earlier proofs covered (`overview`, `mcp-catalog`, `skills`, `memory-fusion`, `workspace`, `dojo`, `costs`, `consents`, `agent-panel`, `orchestrator`, `approvals`, `skills-evals`, `graph`, `cost-attribution`, `agent-efficiency`, `mcp-fleet`, `skill-matrix`, `cloudflare`, `deliveries`, `discovery`, `feedback`).

| Theme | Axe violations (nodes) |
| --- | ---: |
| `phosphor` | 0 |
| `paper` | 0 |
| `graphite` | 0 |
| `sand` | 0 |
| `nord` | 0 |
| `contrast` | 0 |
| `solarized` | 0 |
| `pastel` | 0 |

Run result: `R381_A11Y ok: 21 routes x 8 themes, 23 link checks, 33 screenshots` (exit 0, `failures: []`).

Stored under `console/docs/proof/r381-shots/`:

- `axe-phosphor.json`, `axe-paper.json`, `axe-graphite.json`, `axe-sand.json`, `axe-nord.json`, `axe-contrast.json`, `axe-solarized.json`, `axe-pastel.json` — per-theme result for every route.
- `audit.json` — combined theme totals, link findings, link audits in six languages, table and dialog keyboard results and screenshot list.
- 32 view screenshots: `shot-<theme>-<consents|deliveries|discovery|feedback>.png` for all eight themes, plus `shot-phosphor-settings-focus.png`.

## 4. Links

- Every visible link has visible text or an `aria-label` in the audited routes (23 link checks in English across the 21 routes; 3 link checks per language on `skills` and `cloudflare` in en/pl/de/es/fr/uk). `failures` is empty.
- External links now say they open a new tab with a new localized key `a11y.externalNewTab` (Polish, English, German, Spanish, French, Ukrainian) in `console/scripts/i18n-base.json` and the matching `i18n-<lang>/part-109-a11y.json` files. Updated external anchors: `SkillsGateView` documentation link and the three `CloudflarePagesView` project/dependency/output links (`aria-label` carries the phrase, `rel="noopener noreferrer"`, `target="_blank"`).
- The internal session-report PDF download link in `SessionReportExportModal` keeps visible text and now uses `rel="noopener noreferrer"`. No link is the only path to an action that also exists as a button; the audited actions stay on buttons (or have a button next to the link).

## 5. Widths

`npx tsx scripts/i18n-widths.mts` ran on the built console:

- Run of 2026-12-20T11:05:17.398Z: **50 routes x 375/768/1024/1440 px x en/pl/de/es/uk/fr**, Chromium 141.0.7390.37.
- Overflow: **0** of **1200** measurements read over 0 px.
- Polish in English: **0** Polish words and **0** letters on **0** routes (50 routes clean).
- Layout QA: **0** findings on **0** of **1200** views (3600 checks: overlap, clipped label, chrome height).
- Final line: `Width proof passed: no overflow, no new Polish in English, no layout QA findings.` (exit 0). The earlier R327/R350 width fixes are unchanged; no CSS/layout rule changed in R381.

The generated files under `console/docs/proof-i18n/` from this local run were restored after reading the result, to keep this commit focused on R381; the command regenerates them.

## 6. Bundle size (before and after)

The repository's 102,400 B gzip budget is the root site initial JS check (`scripts/check-budget.mjs`, `MAIN_KB = 100`); it is not a 102,400 B limit on the console's Vite shared chunk.

| Measurement | Before R381 | After R381 |
| --- | ---: | ---: |
| Root site initial JS gzip (`index` + `cx` + `facts` + `chart-data`) | 98,622 B | 98,617 B |
| Root site `check-budget.mjs` | n/a (not changed by R381) | `main JS 96.3 kB gzip of 100 kB`; `check-budget: within budget` |
| Console Vite `dist/assets/index-*.js` (raw / gzip) | 3,774.25 kB / 1,304.28 kB | 3,778.48 kB / 1,305.39 kB |

Before R381 the root site initial JS was **98,622 B** on the starting main; after rebasing onto the latest remote main and rebuilding it is **98,617 B** (3,783 B under the unchanged 102,400 B limit), 41 B lower than R373's 98,658 B because of other chats' site work. R381 touched no root-site source. R381's console-only additions raised the Vite shared console chunk by 4.23 kB raw / 1.11 kB gzip (including the remote rebase's console changes) for the dialog-focus hook, table-keyboard helper and one localized key. The 102,400 B limit was not changed.

## 7. Gates

Run on the R381 tree after the last code edit, from `console/` unless noted.

| Gate | Result |
| --- | --- |
| `npm test` | PASS — log ends `context-ci-hook.test.ts: ok`; `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`; suite count **88** |
| `npm run lint` (`tsc --noEmit`) | PASS (exit 0) |
| `npm run build` | PASS (exit 0) — Vite client plus `build:server` |
| `npm run i18n:gate` | PASS (exit 0) — `115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths` |
| `npm run verify:docs` (`cd agent-env-mcp-server`) | PASS (exit 0) — 29 files, every link, anchor, number and console catalogue check passed. The earlier unrelated `r377-site-release-sync.md` warning was fixed on remote `main` by another chat before the final rebase; R381 did not edit that file. |
| `MCP_AIO_DIR=. npm run check:facts` (repo root) | PASS (exit 0) — `0.1.73`, 391 tools in 52 groups, 88 suites, 7 profiles |
| `npm run verify:generated` | PASS — 7/7 artifacts fresh (security-scan, capability-map, facts-files, tools-snapshot, context-cost, site-release-history, site-build-id) |
| `npm run security:scan` | PASS (exit 0) — `high=0 medium=108 files=370 packages=394`; report refreshed |
| `npx tsx scripts/r381-a11y-check.mts` | PASS (exit 0) — 0 axe nodes on 21 routes x 8 themes; 23 link checks; 33 screenshots |
| `npx tsx scripts/i18n-widths.mts` | PASS (exit 0) — 0/1200 overflow, 0 Polish in English, 0 layout findings |
| `bun run build` (repo root) | PASS (exit 0) — `check-budget: within budget`; initial JS 98,622 B gzip |
| `git diff --check` | PASS |

## 8. Files changed

- New: `console/src/lib/modal-focus.ts`, `console/src/lib/table-keyboard.ts`, `console/scripts/r381-a11y-check.mts`, `console/scripts/i18n-{de,es,fr,uk}/part-109-a11y.json`, `console/docs/proof/r381-shots/` (audit JSON and screenshots, force-added), this proof.
- Changed source: `console/src/App.tsx`, `console/src/components/{AgentProfiler,AgentStateSyncBar,McpFleetAuditExportModal,McpJsonRpcTelemetryDrawer,SessionReportExportModal,SkillBuilderModal,TechnicalEvidenceModal}.tsx`, `console/src/views/{CloudflarePagesView,ConsentsView,DeliveriesView,DiscoveryView,FeedbackView,SkillsGateView}.tsx`, `console/src/lib/locales/*.ts` (generated from `i18n-base.json` + the new part file).
- Changed tests/docs: `console/tests/console-views.test.ts`, `console/docs/operator-runbook.md` (Keyboard and axe status section), `console/docs/proof-security/dependency-scan.md` (refreshed by `security:scan`).
- Push-CI fix (follow-up commit): removed the unused catalog key `konsensus-1-rundy-0-8nd3f` left by the remote R387 commit from `i18n-catalog.json`, `i18n-en.json` and the de/es/fr/uk part files, then regenerated all six locales; the `self-improvement.test.ts` i18n guard (`no catalog entry is unused`) and `npm run i18n:gate` pass.

## 9. CI after push

The commit was rebased onto the latest remote `main` and pushed; check-runs for the pushed commit are reported in the final message. The two expected site-deploy failures (`Page against the repository` and `Deploy production site`) stay red on the deploy credential and were left alone; `Operator console` must stay green.
