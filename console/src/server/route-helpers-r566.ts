// R566: small route-only helpers live in separate source modules but ship as
// one lazy chunk. Cold start parses none of them, and the first operator/route
// call that needs any helper loads this single chunk instead of a dozen tiny
// files (fewer files to open and compile on the cold path).
export { evaluateSecurityPosture } from '../../agent-env-mcp-server/src/lib/security-posture.js'
export { simulatePolicyImpact } from '../../agent-env-mcp-server/src/lib/policy-simulator.js'
export {
  buildClientCompatibilityReport,
  exportSanitizedSettings,
  runPostUpdateSelfDiagnostics,
} from '../../agent-env-mcp-server/src/lib/operator-export.js'
export { buildAgentPanelReport, buildPeriodValueReport } from '../../agent-env-mcp-server/src/lib/period-value-report.js'
export { buildApiContractDocument, diffApiContracts } from '../../agent-env-mcp-server/src/lib/api-contract.js'
export {
  generateHostSetupSnippet,
  listSupportedSetupHosts,
  validateHostClientConfig,
} from '../../agent-env-mcp-server/src/lib/host-setup-generator.js'
export { EVAL_V1_GROUPS, loadEvalV1Tasks, scoreEvalV1Results } from '../../agent-env-mcp-server/src/lib/eval-v1-scorer.js'
export { autoRotateTaskArchiveTrustStoreKey, loadTaskArchiveTrustStore } from '../../agent-env-mcp-server/src/lib/task-archive-stream.js'
export {
  diagnoseProjectBinding,
  listAllowedProjects,
  resolveAllowedProjectPath,
  verifyWriteBinding,
} from './project-binding.js'
export { DEV_TOOLKIT_OPS, runDevUtilityAsync } from '../../agent-env-mcp-server/src/lib/dev-toolkit.js'
export {
  getMcpPreset,
  inspectPresetSecrets,
  prepareOrInstallPreset,
  recommendMcpPresetsForTask,
  searchMcpCatalog,
} from '../../agent-env-mcp-server/src/lib/mcp-catalog.js'
export {
  buildSlaMetricsExport,
  renderSlaMetricsContent,
  slaMetricsSigningPayload,
  trimSlaMetricsChain,
  verifySlaMetricsChain,
  verifySlaMetricsExport,
} from '../../agent-env-mcp-server/src/lib/sla-metrics-export.js'
export { semanticSearchSkills, reindexAllSkillVectors } from './skill-semantic.js'
export { buildAgentHealthReport } from './agent-health.js'
export { buildPerformanceHeatmapReport } from './performance-heatmap.js'
export { buildGraphSnapshot, searchMemoryGraph } from './graph-search.js'
export { buildProbeCatalog, probeToolSearch } from './tool-search-probe.js'
export { registerConsolidatedRoutes } from './consolidated-routes.js'
export { registerConsolidatedBrowserRoutes } from './consolidated-browser-routes.js'
export { AutoUpdateManager } from './auto-update.js'
