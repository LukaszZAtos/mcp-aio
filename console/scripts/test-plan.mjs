#!/usr/bin/env node
/*
  One ordered plan for the console suites, run whole locally and in four shards
  in CI.

  `npm test` used to be a single 83-command chain glued with `&&`. In CI that
  chain ran as one step inside the `Operator console` job: 434 s of a 711 s job
  that no other job could start before, so it was a third of the wall time of a
  whole CI run.

  The commands still run in the same order, with the same arguments, and any
  failing command still stops the run with its own exit code — the difference is
  that `--shard <n>` runs only one part, so the four parts run at the same time
  in four jobs. `npm test` keeps running everything, in order, for a local
  check.

    node scripts/test-plan.mjs --shard all          # what `npm test` runs
    node scripts/test-plan.mjs --shard 2            # one CI shard
    node scripts/test-plan.mjs --shard 2 --timings=plan.json
    node scripts/test-plan.mjs --list               # shard sizes, no running

  `--timeout=<seconds>` caps one command and records the cap instead of stopping
  the run. It exists for the measurement pass: a suite that waits on this
  machine's filesystem for minutes still has a number, and the rest of the plan
  gets measured. CI never passes it, so no job there can silently drop a suite.

  Shard sizes come from the measured duration of every command on the CI image
  (see console/docs/proof/ci-shard-plan.md), not from a guess: the parts are cut
  so their measured totals stay within a few seconds of each other. A command
  added to the plan belongs to exactly one shard: `tests/test-plan.test.ts`
  fails when a command appears twice, disappears, or names a file that is not
  there.

  Two commands need `dist-server` before they start: `scripts/resume-outcomes.mts`
  and `scripts/task-handoff.mts` drive the built stdio server. In the single chain
  they found it because `tests/lazy-tools.test.ts` runs earlier and builds it; a
  part that holds one of them has no earlier command, so the CI job runs
  `npm run build:server` before the part. Running a part by hand after a fresh
  checkout needs the same build.
*/
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
// `npm test` gets node_modules/.bin on PATH for free; the plan needs the same
// so `tsx` resolves when the script is run directly or from a shard runner.
const env = {
  ...process.env,
  PATH: `${join(consoleRoot, 'node_modules', '.bin')}:${join(consoleRoot, '..', 'node_modules', '.bin')}:${process.env.PATH ?? ''}`,
}

/**
 * The plan, in the order the single chain used to run. Labels are what the
 * shard runner prints, so a failure names the suite rather than a command
 * number.
 */
export const PLAN = [
  'tsx scripts/i18n-build.mts --check',
  'tsx --test tests/task-queue.test.ts tests/latency-monitor.test.ts tests/workspace-probe.test.ts',
  'tsx tests/multi-workspace.test.ts',
  'tsx tests/playbooks.test.ts',
  'tsx tests/transport-conformance.test.ts',
  'tsx tests/restart-continuity.test.ts',
  'tsx tests/r8d-output-otel.test.ts',
  'tsx tests/self-improvement.test.ts',
  'tsx --test tests/agent-ux-scenario.test.ts tests/task-outcomes.test.ts',
  'npm run eval:outcomes',
  'tsx tests/agent-ux-gateway.test.ts',
  'tsx tests/gateway-observability.test.ts',
  'tsx tests/tool-surface.test.ts',
  'tsx tests/agent-ux-results.test.ts',
  'tsx tests/tool-descriptions-scan.test.ts',
  'tsx tests/mcp-apps.test.ts',
  'tsx tests/execution-security.test.ts',
  'tsx tests/r473-secret-redaction.test.ts',
  'tsx tests/oauth-discovery.test.ts',
  'tsx tests/resilience.test.ts',
  'tsx tests/token-budget.test.ts',
  'tsx --test tests/bench-regression-gate.test.ts',
  'tsx tests/skill-gate.test.ts',
  'tsx tests/task-conflict.test.ts',
  'tsx tests/previous-assets.test.ts',
  'tsx tests/resource-notification-targets.test.ts',
  'tsx tests/browser-probe.test.ts',
  'tsx tests/overview-recovery.test.ts',
  'tsx tests/swarm-analytics.test.ts',
  'tsx tests/skill-routing.test.ts',
  'npm run eval:skills',
  'npm run eval:transfer',
  'tsx tests/capability-gaps.test.ts',
  'tsx tests/capabilities.test.ts',
  'tsx tests/console-views.test.ts',
  'tsx tests/route-authz-audit.test.ts',
  'tsx tests/mcp-surface-docs.test.ts',
  'tsx tests/state.test.ts',
  'tsx tests/audit.test.ts',
  'tsx tests/osiris-report.test.ts',
  'tsx tests/date-audit.test.ts',
  'tsx tests/tool-latency-auto-limits.test.ts',
  'tsx tests/lazy-tools.test.ts',
  'tsx scripts/resume-outcomes.mts',
  'tsx scripts/task-handoff.mts',
  'tsx tests/usage-learning.test.ts',
  'npm run eval:usage-ranking',
  'npm run eval:usage-ambiguous',
  'tsx tests/site-learning-data.test.ts',
  'tsx tests/site-improvement-data.test.ts',
  'tsx tests/site-observability-data.test.ts',
  'tsx tests/site-context-optimizer-data.test.ts',
  'tsx tests/site-oauth-conformance-data.test.ts',
  'tsx tests/site-accuracy-data.test.ts',
  'tsx tests/site-start-data.test.ts',
  'tsx tests/no-private-address.test.ts',
  'tsx tests/site-calculator-data.test.ts',
  'tsx tests/command-palette.test.ts',
  'tsx tests/console-find.test.ts',
  'tsx tests/tool-search-quality.test.ts',
  'tsx tests/language-intent.test.ts',
  'tsx tests/snapshot-intent.test.ts',
  'tsx tests/site-gallery-data.test.ts',
  'tsx tests/site-structured-data.test.ts',
  'tsx tests/usage-learning-view.test.ts',
  'tsx tests/search-probe-view.test.ts',
  'tsx tests/feedback-view.test.ts',
  'tsx tests/discovery.test.ts',
  'tsx tests/discovery-view.test.ts',
  'tsx tests/deliveries.test.ts',
  'tsx tests/deliveries-view.test.ts',
  'tsx tests/feedback.test.ts',
  'tsx tests/server-card.test.ts',
  'tsx tests/events-extension.test.ts',
  'tsx tests/large-results.test.ts',
  'tsx tests/efficiency-integrity.test.ts',
  'tsx tests/rag-index-integrity.test.ts',
  'tsx tests/inference-retry.test.ts',
  'tsx --test tests/realtime-stream.test.ts',
  'tsx tests/catalog-snapshot.test.ts',
  'tsx tests/external-catalog.test.ts',
  'tsx tests/skills-extension.test.ts',
  'tsx tests/host-smoke.test.ts',
  'tsx tests/release-manifest.test.ts',
  'tsx tests/poisoning-scanner.test.ts',
  'tsx tests/continuous-improvement.test.ts',
  'tsx tests/context-optimizer.test.ts',
  'tsx tests/observability-dashboard.test.ts',
  'tsx tests/context-ci-hook.test.ts',
  'tsx tests/instincts.test.ts',
  'tsx tests/ci-concurrency-groups.test.ts',
  'tsx tests/osiris-loop-feedback.test.ts',
  'tsx tests/user-language.test.ts',
  'tsx tests/user-language-http.test.ts',
  'tsx tests/cost-forecast.test.ts',
  'tsx tests/policy-simulator.test.ts',
  'tsx tests/dry-run.test.ts',
  'tsx tests/skill-marketplace.test.ts',
  'tsx tests/external-agent-simulator.test.ts',
  'tsx tests/tool-description-gate.test.ts',
  'tsx tests/r581-gate-metadata.test.ts',
  'tsx tests/r582-conformance-score.test.ts',
  'tsx tests/r582-metadata-scan.test.ts',
  'tsx tests/r583-header-metering.test.ts',
  'tsx tests/r584-public-demo.test.ts',
  'tsx tests/r585-demo-metadata-diff.test.ts',
  'tsx tests/r586-header-nav.test.ts',
  'tsx tests/r586-access-default-budget.test.ts',
  'tsx tests/r588-tool-language.test.ts',
  'tsx tests/r589-tool-definition-hash.test.ts',
  'tsx tests/r590-header-metering-overview.test.ts',
  'tsx tests/r591-key-cost-limit.test.ts',
  'tsx tests/r592-context-pack.test.ts',
  'tsx tests/r598-context-pack-allocation.test.ts',
  'tsx tests/r599-context-pack-regression.test.ts',
  'tsx tests/r600-context-pack-build-tool.test.ts',
  'tsx tests/r601-sep-2792-mismatch-cache.test.ts',
  'tsx tests/r602-visual-check.test.ts',
  'tsx tests/sep-voting-readiness.test.ts',
  'tsx tests/r604-performance.test.ts',
  'tsx tests/key-cost-limits.test.ts',
  'tsx tests/r581-default-budget-policy.test.ts',
  'tsx tests/config-audit.test.ts',
  'tsx tests/mcp-headers.test.ts',
  'tsx tests/r551-subject-gate.test.ts',
  'tsx tests/r551-budget-editor.test.ts',
  'tsx tests/r551-config-audit.test.ts',
  'tsx tests/r551-header-crosscheck.test.ts',
  'tsx tests/r552-budget-preview.test.ts',
  'tsx tests/r552-gate-approve-all.test.ts',
  'tsx tests/r552-audit-export.test.ts',
  'tsx tests/r552-header-log-only.test.ts',
  'tsx tests/r553-budget-history-alerts.test.ts',
  'tsx tests/r553-gate-unapprove-preview.test.ts',
  'tsx tests/r553-audit-rotation-xlsx.test.ts',
  'tsx tests/r553-headers-panel.test.ts',
  'tsx tests/r554-budget-history-csv.test.ts',
  'tsx tests/r554-gate-bulk-history.test.ts',
  'tsx tests/r554-audit-cli-rotation.test.ts',
  'tsx tests/r554-headers-metrics-expiry.test.ts',
  'tsx tests/r555-budget-forecast-compare-alert.test.ts',
  'tsx tests/r555-gate-expiry-restore.test.ts',
  'tsx tests/r555-audit-chain-manifest-expiry.test.ts',
  'tsx tests/r555-headers-method-trend-alert.test.ts',
  'tsx tests/r556-budget-scope-forecast-alert-csv.test.ts',
  'tsx tests/r556-gate-expiry-edit-bulk-filter.test.ts',
  'tsx tests/r556-audit-anchor-chain-cli-history.test.ts',
  'tsx tests/r556-headers-new-client-histogram-csv.test.ts',
  'tsx tests/r557-budget-forecast-chart-alerts-csv.test.ts',
  'tsx tests/r557-gate-default-expiry-notice-restore-filter.test.ts',
  'tsx tests/r557-audit-anchor-history-manifest-rotation-confirm.test.ts',
  'tsx tests/r557-headers-new-client-threshold-histogram-range-methods-csv.test.ts',
  'tsx tests/r558-startup-profile-compare.test.ts',
  'tsx tests/r558-forecast-history-ui-filter.test.ts',
  'tsx tests/r558-header-methods-time-filter.test.ts',
  'tsx tests/r558-audit-anchor-manifest-ui.test.ts',
  'tsx tests/r559-startup-window-compare.test.ts',
  'tsx tests/r559-forecast-presets.test.ts',
  'tsx tests/r559-audit-anchor-verify-ui.test.ts',
  'tsx tests/r559-lazy-route-modules.test.ts',
  'tsx tests/r560-lazy-stores.test.ts',
  'tsx tests/r560-forecast-30d-persistence.test.ts',
  'tsx tests/r560-method-trend.test.ts',
  'tsx tests/r560-audit-auto-verify.test.ts',
  'tsx tests/r561-lazy-stores.test.ts',
  'tsx tests/r561-trend-rows.test.ts',
  'tsx tests/r561-audit-alerts-filter.test.ts',
  'tsx tests/r561-method-threshold.test.ts',
  'tsx tests/r561-memory-floor.test.ts',
  'tsx tests/r562-lazy-modules.test.ts',
  'node tests/checkout-timeout-sim.mjs',
  'tsx tests/r571-module-boundaries.test.ts',
  'tsx tests/r571-site-check.test.ts',
  'tsx tests/r573-latency-stability.test.ts',
  'tsx tests/r573-proof-freshness.test.ts',
  'tsx tests/r574-site-version-mock-live.test.ts',
  'tsx tests/r574-latency-history.test.ts',
  'tsx tests/r575-regressions.test.ts',
  'tsx tests/test-plan.test.ts',
  'tsx tests/agent-skill.test.ts',
  'tsx tests/all-in-one-power-pack.test.ts',
  'tsx tests/api-contract.test.ts',
  'tsx tests/api-schema-inspect.test.ts',
  'tsx tests/bridge-policy.test.ts',
  'tsx tests/code-diagnostics.test.ts',
  'tsx tests/config-validate-and-docs.test.ts',
  'tsx tests/console-serving-404.test.ts',
  'tsx tests/container-inspect-and-detect.test.ts',
  'tsx tests/cron-and-trace-recovery.test.ts',
  'tsx tests/dep-audit.test.ts',
  'tsx tests/dev-toolkit.test.ts',
  'tsx tests/doc-image-ocr.test.ts',
  'tsx tests/dojo-schedule-recovery.test.ts',
  'tsx tests/env-audit-and-metrics.test.ts',
  'tsx tests/eval-receipt.test.ts',
  'tsx tests/eval-v1-scorer.test.ts',
  'tsx tests/extended-docs-and-rag.test.ts',
  'tsx tests/external-db.test.ts',
  'tsx tests/fleet-coordinator.test.ts',
  'tsx tests/forge-and-chat-webhooks.test.ts',
  'tsx tests/gateway-cache.test.ts',
  'tsx tests/git-insights.test.ts',
  'tsx tests/headers-wellknown-webhooks.test.ts',
  'tsx tests/host-cli-ops-and-schedule-preview.test.ts',
  'tsx tests/host-setup-generator.test.ts',
  'tsx tests/links-and-import-graph.test.ts',
  'tsx tests/mcp-catalog.test.ts',
  'tsx tests/memory-recall-corpus.test.ts',
  'tsx tests/mime-shim.test.ts',
  'tsx tests/model-benchmark.test.ts',
  'tsx tests/net-inspect.test.ts',
  'tsx tests/operator-export-and-compat.test.ts',
  'tsx tests/output-guardrail.test.ts',
  'tsx tests/package-verify-osv.test.ts',
  'tsx tests/period-value-and-agent-panel.test.ts',
  'tsx tests/private-repo-auth.test.ts',
  'tsx tests/project-binding.test.ts',
  'tsx tests/r608-owner-limits.test.ts',
  'tsx tests/r608-owner-limits-http.test.ts',
  'tsx tests/r609-quality-panel.test.ts',
  'tsx tests/r610-tool-alerts.test.ts',
  'tsx tests/r611-testability.test.ts',
  'tsx tests/r612-http-retry.test.ts',
  'tsx tests/rag-fts5-scale.test.ts',
  'tsx tests/rdap-and-data-utils.test.ts',
  'tsx tests/reference-connectors.test.ts',
  'tsx tests/release-notes-and-licenses.test.ts',
  'tsx tests/research-feeds.test.ts',
  'tsx tests/resumable-run.test.ts',
  'tsx tests/sbom-and-secret-rules.test.ts',
  'tsx tests/security-posture.test.ts',
  'tsx tests/skill-effectiveness.test.ts',
  'tsx tests/skill-offline-bundle.test.ts',
  'tsx tests/skill-provenance.test.ts',
  'tsx tests/skill-repo-import.test.ts',
  'tsx tests/skill-repo-preview.test.ts',
  'tsx tests/skill-triggers.test.ts',
  'tsx tests/status-and-doctor.test.ts',
  'tsx tests/team-memory-policy.test.ts',
  'tsx tests/tech-connectors.test.ts',
  'tsx tests/token-loop-guard.test.ts',
  'tsx tests/tool-error-recovery.test.ts',
  'tsx tests/tool-hooks.test.ts',
  'tsx tests/trace-anomaly.test.ts',
  'tsx tests/unified-catalog-and-host-probe.test.ts',
]

/**
 * Which commands of `PLAN` belong to which CI shard, named by the command
 * itself rather than by its position. Indexes were the first shape here, and a
 * merge from `main` that added two suites to the chain shifted every index after
 * them: the parts would have run the wrong suites, or past the end of the plan,
 * and CI would have said green. A name cannot shift. The guard in
 * `tests/test-plan.test.ts` still fails when a command is in two parts, in none,
 * or is not in `PLAN` at all.
 *
 * Measured per-command durations are in console/docs/proof/ci-shard-plan.md;
 * the parts are laid out so the measured totals stay within a few seconds.
 */
export const SHARDS = [
  [
    'tsx scripts/i18n-build.mts --check',
    'tsx tests/multi-workspace.test.ts',
    'tsx tests/transport-conformance.test.ts',
    'tsx tests/restart-continuity.test.ts',
    'tsx --test tests/agent-ux-scenario.test.ts tests/task-outcomes.test.ts',
    'npm run eval:outcomes',
    'tsx tests/gateway-observability.test.ts',
    'tsx tests/resilience.test.ts',
    'tsx --test tests/bench-regression-gate.test.ts',
    'tsx tests/task-conflict.test.ts',
    'tsx tests/previous-assets.test.ts',
    'tsx tests/overview-recovery.test.ts',
    'tsx tests/swarm-analytics.test.ts',
    'tsx tests/skill-routing.test.ts',
    'npm run eval:skills',
    'tsx tests/console-views.test.ts',
    'tsx tests/route-authz-audit.test.ts',
    'tsx tests/site-context-optimizer-data.test.ts',
    'tsx tests/site-start-data.test.ts',
    'tsx tests/no-private-address.test.ts',
    'tsx --test tests/realtime-stream.test.ts',
    'tsx tests/context-optimizer.test.ts',
    'tsx tests/instincts.test.ts',
    'tsx tests/osiris-loop-feedback.test.ts',    'tsx tests/agent-skill.test.ts',
    'tsx tests/bridge-policy.test.ts',
    'tsx tests/container-inspect-and-detect.test.ts',
    'tsx tests/doc-image-ocr.test.ts',
    'tsx tests/eval-v1-scorer.test.ts',
    'tsx tests/forge-and-chat-webhooks.test.ts',
    'tsx tests/host-cli-ops-and-schedule-preview.test.ts',
    'tsx tests/memory-recall-corpus.test.ts',
    'tsx tests/operator-export-and-compat.test.ts',
    'tsx tests/private-repo-auth.test.ts',
    'tsx tests/rag-fts5-scale.test.ts',
    'tsx tests/research-feeds.test.ts',
    'tsx tests/skill-effectiveness.test.ts',
    'tsx tests/skill-repo-preview.test.ts',
    'tsx tests/tech-connectors.test.ts',
    'tsx tests/trace-anomaly.test.ts',

  ],
  [
    'tsx --test tests/task-queue.test.ts tests/latency-monitor.test.ts tests/workspace-probe.test.ts',
    'tsx tests/r8d-output-otel.test.ts',
    'tsx tests/agent-ux-gateway.test.ts',
    'tsx tests/token-budget.test.ts',
    'tsx tests/capability-gaps.test.ts',
    'tsx tests/mcp-surface-docs.test.ts',
    'tsx tests/audit.test.ts',
    'tsx tests/osiris-report.test.ts',
    'tsx tests/date-audit.test.ts',
    'tsx tests/tool-latency-auto-limits.test.ts',
    'tsx tests/lazy-tools.test.ts',
    'npm run eval:usage-ranking',
    'npm run eval:usage-ambiguous',
    'tsx tests/site-improvement-data.test.ts',
    'tsx tests/site-accuracy-data.test.ts',
    'tsx tests/site-calculator-data.test.ts',
    'tsx tests/command-palette.test.ts',
    'tsx tests/snapshot-intent.test.ts',
    'tsx tests/site-gallery-data.test.ts',
    'tsx tests/site-structured-data.test.ts',
    'tsx tests/search-probe-view.test.ts',
    'tsx tests/feedback.test.ts',
    'tsx tests/host-smoke.test.ts',
    'tsx tests/release-manifest.test.ts',
    'tsx tests/continuous-improvement.test.ts',
    'tsx tests/test-plan.test.ts',    'tsx tests/all-in-one-power-pack.test.ts',
    'tsx tests/code-diagnostics.test.ts',
    'tsx tests/cron-and-trace-recovery.test.ts',
    'tsx tests/dojo-schedule-recovery.test.ts',
    'tsx tests/extended-docs-and-rag.test.ts',
    'tsx tests/gateway-cache.test.ts',
    'tsx tests/host-setup-generator.test.ts',
    'tsx tests/mime-shim.test.ts',
    'tsx tests/output-guardrail.test.ts',
    'tsx tests/project-binding.test.ts',
    'tsx tests/rdap-and-data-utils.test.ts',
    'tsx tests/resumable-run.test.ts',
    'tsx tests/skill-offline-bundle.test.ts',
    'tsx tests/skill-triggers.test.ts',
    'tsx tests/token-loop-guard.test.ts',
    'tsx tests/unified-catalog-and-host-probe.test.ts',

  ],
  [
    'tsx tests/playbooks.test.ts',
    'tsx tests/tool-surface.test.ts',
    'tsx tests/agent-ux-results.test.ts',
    'tsx tests/tool-descriptions-scan.test.ts',
    'tsx tests/execution-security.test.ts',
    'tsx tests/oauth-discovery.test.ts',
    'tsx tests/resource-notification-targets.test.ts',
    'tsx tests/capabilities.test.ts',
    'tsx scripts/task-handoff.mts',
    'tsx tests/site-observability-data.test.ts',
    'tsx tests/console-find.test.ts',
    'tsx tests/tool-search-quality.test.ts',
    'tsx tests/feedback-view.test.ts',
    'tsx tests/discovery-view.test.ts',
    'tsx tests/deliveries.test.ts',
    'tsx tests/server-card.test.ts',
    'tsx tests/events-extension.test.ts',
    'tsx tests/efficiency-integrity.test.ts',
    'tsx tests/skills-extension.test.ts',
    'tsx tests/poisoning-scanner.test.ts',
    'tsx tests/context-ci-hook.test.ts',
    'tsx tests/ci-concurrency-groups.test.ts',
    'tsx tests/cost-forecast.test.ts',    'tsx tests/api-contract.test.ts',
    'tsx tests/config-validate-and-docs.test.ts',
    'tsx tests/dep-audit.test.ts',
    'tsx tests/env-audit-and-metrics.test.ts',
    'tsx tests/external-db.test.ts',
    'tsx tests/git-insights.test.ts',
    'tsx tests/links-and-import-graph.test.ts',
    'tsx tests/model-benchmark.test.ts',
    'tsx tests/package-verify-osv.test.ts',
    'tsx tests/r608-owner-limits.test.ts',
    'tsx tests/reference-connectors.test.ts',
    'tsx tests/sbom-and-secret-rules.test.ts',
    'tsx tests/skill-provenance.test.ts',
    'tsx tests/status-and-doctor.test.ts',
    'tsx tests/tool-error-recovery.test.ts',

  ],
  [
    'tsx tests/self-improvement.test.ts',
    'tsx tests/mcp-apps.test.ts',
    'tsx tests/r473-secret-redaction.test.ts',
    'tsx tests/skill-gate.test.ts',
    'tsx tests/browser-probe.test.ts',
    'npm run eval:transfer',
    'tsx tests/state.test.ts',
    'tsx scripts/resume-outcomes.mts',
    'tsx tests/usage-learning.test.ts',
    'tsx tests/site-learning-data.test.ts',
    'tsx tests/site-oauth-conformance-data.test.ts',
    'tsx tests/language-intent.test.ts',
    'tsx tests/usage-learning-view.test.ts',
    'tsx tests/discovery.test.ts',
    'tsx tests/deliveries-view.test.ts',
    'tsx tests/large-results.test.ts',
    'tsx tests/rag-index-integrity.test.ts',
    'tsx tests/inference-retry.test.ts',
    'tsx tests/catalog-snapshot.test.ts',
    'tsx tests/external-catalog.test.ts',
    'tsx tests/observability-dashboard.test.ts',
    'tsx tests/user-language.test.ts',
    'tsx tests/user-language-http.test.ts',
    'tsx tests/policy-simulator.test.ts',
    'tsx tests/dry-run.test.ts',
    'tsx tests/skill-marketplace.test.ts',
    'tsx tests/external-agent-simulator.test.ts',
    'tsx tests/tool-description-gate.test.ts',
    'tsx tests/r581-gate-metadata.test.ts',
    'tsx tests/r582-conformance-score.test.ts',
    'tsx tests/r582-metadata-scan.test.ts',
    'tsx tests/r583-header-metering.test.ts',
    'tsx tests/r584-public-demo.test.ts',
    'tsx tests/r585-demo-metadata-diff.test.ts',
    'tsx tests/r586-header-nav.test.ts',
    'tsx tests/r586-access-default-budget.test.ts',
    'tsx tests/r588-tool-language.test.ts',
    'tsx tests/r589-tool-definition-hash.test.ts',
    'tsx tests/r590-header-metering-overview.test.ts',
    'tsx tests/r591-key-cost-limit.test.ts',
    'tsx tests/r592-context-pack.test.ts',
    'tsx tests/r598-context-pack-allocation.test.ts',
    'tsx tests/r599-context-pack-regression.test.ts',
    'tsx tests/r600-context-pack-build-tool.test.ts',
    'tsx tests/r601-sep-2792-mismatch-cache.test.ts',
    'tsx tests/r602-visual-check.test.ts',
    'tsx tests/sep-voting-readiness.test.ts',
    'tsx tests/r604-performance.test.ts',
    'tsx tests/key-cost-limits.test.ts',
    'tsx tests/r581-default-budget-policy.test.ts',
    'tsx tests/config-audit.test.ts',
    'tsx tests/mcp-headers.test.ts',
    'tsx tests/r551-subject-gate.test.ts',
    'tsx tests/r551-budget-editor.test.ts',
    'tsx tests/r551-config-audit.test.ts',
    'tsx tests/r551-header-crosscheck.test.ts',
    'tsx tests/r552-budget-preview.test.ts',
    'tsx tests/r552-gate-approve-all.test.ts',
    'tsx tests/r552-audit-export.test.ts',
    'tsx tests/r552-header-log-only.test.ts',
    'tsx tests/r553-budget-history-alerts.test.ts',
    'tsx tests/r553-gate-unapprove-preview.test.ts',
    'tsx tests/r553-audit-rotation-xlsx.test.ts',
    'tsx tests/r553-headers-panel.test.ts',
    'tsx tests/r554-budget-history-csv.test.ts',
    'tsx tests/r554-gate-bulk-history.test.ts',
    'tsx tests/r554-audit-cli-rotation.test.ts',
    'tsx tests/r554-headers-metrics-expiry.test.ts',
    'tsx tests/r555-budget-forecast-compare-alert.test.ts',
    'tsx tests/r555-gate-expiry-restore.test.ts',
    'tsx tests/r555-audit-chain-manifest-expiry.test.ts',
    'tsx tests/r555-headers-method-trend-alert.test.ts',
    'tsx tests/r556-budget-scope-forecast-alert-csv.test.ts',
    'tsx tests/r556-gate-expiry-edit-bulk-filter.test.ts',
    'tsx tests/r556-audit-anchor-chain-cli-history.test.ts',
    'tsx tests/r556-headers-new-client-histogram-csv.test.ts',
    'tsx tests/r557-budget-forecast-chart-alerts-csv.test.ts',
    'tsx tests/r557-gate-default-expiry-notice-restore-filter.test.ts',
    'tsx tests/r557-audit-anchor-history-manifest-rotation-confirm.test.ts',
    'tsx tests/r557-headers-new-client-threshold-histogram-range-methods-csv.test.ts',
    'tsx tests/r558-startup-profile-compare.test.ts',
    'tsx tests/r558-forecast-history-ui-filter.test.ts',
    'tsx tests/r558-header-methods-time-filter.test.ts',
    'tsx tests/r558-audit-anchor-manifest-ui.test.ts',
    'tsx tests/r559-startup-window-compare.test.ts',
    'tsx tests/r559-forecast-presets.test.ts',
    'tsx tests/r559-audit-anchor-verify-ui.test.ts',
    'tsx tests/r559-lazy-route-modules.test.ts',
    'tsx tests/r560-lazy-stores.test.ts',
    'tsx tests/r560-forecast-30d-persistence.test.ts',
    'tsx tests/r560-method-trend.test.ts',
    'tsx tests/r560-audit-auto-verify.test.ts',
    'tsx tests/r561-lazy-stores.test.ts',
    'tsx tests/r561-trend-rows.test.ts',
    'tsx tests/r561-audit-alerts-filter.test.ts',
    'tsx tests/r561-method-threshold.test.ts',
    'tsx tests/r561-memory-floor.test.ts',
    'tsx tests/r562-lazy-modules.test.ts',
    'node tests/checkout-timeout-sim.mjs',
    'tsx tests/r571-module-boundaries.test.ts',
    'tsx tests/r571-site-check.test.ts',
    'tsx tests/r573-latency-stability.test.ts',
    'tsx tests/r573-proof-freshness.test.ts',
    'tsx tests/r574-site-version-mock-live.test.ts',
    'tsx tests/r574-latency-history.test.ts',
    'tsx tests/r575-regressions.test.ts',    'tsx tests/api-schema-inspect.test.ts',
    'tsx tests/console-serving-404.test.ts',
    'tsx tests/dev-toolkit.test.ts',
    'tsx tests/eval-receipt.test.ts',
    'tsx tests/fleet-coordinator.test.ts',
    'tsx tests/headers-wellknown-webhooks.test.ts',
    'tsx tests/mcp-catalog.test.ts',
    'tsx tests/net-inspect.test.ts',
    'tsx tests/period-value-and-agent-panel.test.ts',
    'tsx tests/r608-owner-limits-http.test.ts',
  'tsx tests/r609-quality-panel.test.ts',
  'tsx tests/r610-tool-alerts.test.ts',
  'tsx tests/r611-testability.test.ts',
  'tsx tests/r612-http-retry.test.ts',
    'tsx tests/release-notes-and-licenses.test.ts',
    'tsx tests/security-posture.test.ts',
    'tsx tests/skill-repo-import.test.ts',
    'tsx tests/team-memory-policy.test.ts',
    'tsx tests/tool-hooks.test.ts',

  ],
]

export function shardCommands(shard) {
  return SHARDS[shard - 1].map((command) => {
    // The parts name commands, so a part can only go wrong by naming one the
    // plan does not hold — never by pointing at a position that moved.
    if (!PLAN.includes(command)) throw new Error(`shard ${shard} runs ${command}, which is not in the plan`)
    return command
  })
}

/**
 * A planned command as a program and its arguments. The plan holds no shell
 * syntax — no pipes, no redirections, no quoting, no `&&` — so nothing here is
 * started through a shell: a suite that a shell would have to interpret is a
 * suite this runner cannot promise to run the same way twice.
 */
function splitCommand(command) {
  const [program, ...rest] = command.split(/\s+/).filter(Boolean)
  if (!program) throw new Error(`empty command in the plan: ${JSON.stringify(command)}`)
  const executable = process.platform === 'win32' && program === 'npm' ? 'npm.cmd' : program
  return [executable, rest]
}

function run(command, timeoutSeconds) {
  const started = Date.now()
  const [executable, args] = splitCommand(command)
  const result = spawnSync(executable, args, {
    stdio: 'inherit',
    cwd: consoleRoot,
    env,
    ...(timeoutSeconds ? { timeout: timeoutSeconds * 1000, killSignal: 'SIGKILL' } : {}),
  })
  const seconds = Math.round((Date.now() - started) / 100) / 10
  if (result.error?.code === 'ETIMEDOUT') {
    console.error(`\nTIMEOUT console shard step ${seconds}s (cap ${timeoutSeconds}s): ${command}`)
    return { command, seconds, ok: false, status: 'timeout', capped: true }
  }
  if (result.status !== 0) {
    console.error(`\nFAIL console shard step ${seconds}s: ${command}`)
    console.error(`     exit ${result.status ?? result.signal ?? 'unknown'}`)
    return { command, seconds, ok: false, status: result.status }
  }
  console.log(`PASS console shard step ${seconds}s: ${command}`)
  return { command, seconds, ok: true, status: 0 }
}

function main() {
  const args = process.argv.slice(2)
  const shardArg = args.includes('--shard') ? args[args.indexOf('--shard') + 1] : null
  const inline = args.find((arg) => arg.startsWith('--shard='))
  const shard = shardArg ?? (inline ? inline.slice('--shard='.length) : null)
  const list = args.includes('--list')
  const timingsArg = args.find((arg) => arg.startsWith('--timings='))
  const timeoutArg = args.find((arg) => arg.startsWith('--timeout='))
  const timeoutSeconds = timeoutArg ? Number.parseInt(timeoutArg.slice('--timeout='.length), 10) : 0

  if (list || !shard) {
    console.log(`plan: ${PLAN.length} commands in ${SHARDS.length} shards`)
    SHARDS.forEach((commands, position) => {
      console.log(`  shard ${position + 1}: ${commands.length} command(s)`)
    })
    if (!shard) console.log('\npass --shard <1..' + SHARDS.length + '> or --shard all to run')
    return 0
  }

  let commands
  if (shard === 'all') commands = [...PLAN]
  else {
    const index = Number.parseInt(shard, 10)
    if (!Number.isInteger(index) || index < 1 || index > SHARDS.length) {
      console.error(`console shard: ${shard} is not a shard number between 1 and ${SHARDS.length}`)
      return 2
    }
    commands = shardCommands(index)
    console.log(`console shard ${index}/${SHARDS.length}: ${commands.length} of ${PLAN.length} commands`)
  }

  const results = []
  for (const command of commands) {
    const result = run(command, timeoutSeconds)
    results.push(result)
    if (!result.ok && result.capped) continue
    if (!result.ok) {
      if (timingsArg) writeFileSync(join(consoleRoot, timingsArg.slice('--timings='.length)), `${JSON.stringify(results, null, 2)}\n`)
      return 1
    }
  }
  if (timingsArg) writeFileSync(join(consoleRoot, timingsArg.slice('--timings='.length)), `${JSON.stringify(results, null, 2)}\n`)
  const total = Math.round(results.reduce((sum, result) => sum + result.seconds, 0))
  console.log(`console shard${shard === 'all' ? '' : ` ${shard}`} passed: ${results.length} command(s) in ${total}s`)
  return 0
}

if (process.argv[1] && existsSync(process.argv[1]) && process.argv[1].endsWith('test-plan.mjs')) {
  process.exitCode = main()
}
