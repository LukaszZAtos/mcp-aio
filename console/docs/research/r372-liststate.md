# R372 / T119 — ListState coverage on the remaining panels

**Date:** 2026-12-20
**Task:** T119 (round 35 research, planned as R366; shipped as R372)
**Scope:** console view empty and error states only. No data fetching, route, deep-link, tool count, threshold, prefix hash or gate change.

## What changed

Before R372, 42 of 51 console view files imported `ListState`. Five data or list panels still used raw local empty or error blocks:

- `AgentPanelView.tsx`: load/action errors and empty token, budget, OOB approval, task, stream, event subscription, event delivery and trace error lists now use `ListState` with a refresh action.
- `LearningView.tsx`: live read error, transition and failure empty blocks and the overall empty report now use `ListState`; the action reads the report again.
- `McpAppsPreviewView.tsx`: load/action errors and the empty OOB approval list now use `ListState` with a refresh action.
- `OverviewView.tsx`: the route error, empty tool groups, empty recent runs and empty recent reflections now use `ListState` with a refresh action; the loading skeleton stays `RouteStates`.
- `QualityView.tsx`: the chart, measurement table and tuning table now fall back to `ListState` empty states with a refresh action. The data is static, so no fetch path changed.

The four R352 intentional local-section views stay unchanged and documented in `console/tests/console-views.test.ts`:

- `ConsentsView.tsx`
- `DeliveriesView.tsx`
- `DiscoveryView.tsx`
- `FeedbackView.tsx`

Each keeps its own `role="status"` section, `role="alert"` section and retry action.

## Result

- `ListState` coverage is **47 of 51** view files; only the four documented local-section exceptions remain without it.
- `ListState` gives errors `role="alert"` with a Retry button and empty states `role="status"` with an action button.
- The coverage rule is checked in the existing `console/tests/console-views.test.ts` suite. No new suite file was added, so the total stays 88.
- The i18n gate stays green; no new UI strings or locale keys were added.
- Proof: `console/docs/proof/r372-round35-next.md`.
