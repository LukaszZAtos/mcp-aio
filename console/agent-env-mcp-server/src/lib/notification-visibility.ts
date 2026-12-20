// The console and server summary must agree even when only one resource is enabled.
export function isVisibleResourceAlert(
  alert: { status: string; resourceType: string; tokenUtilizationPct: number; memoryUtilizationPct: number },
  config: { thresholdPct: number; autoToastEnabled: boolean; includeTokenAlerts: boolean; includeMemoryAlerts: boolean },
): boolean {
  if (alert.status !== 'active' || config.autoToastEnabled === false) return false
  return (
    (config.includeTokenAlerts !== false && (alert.resourceType === 'token_budget' || alert.resourceType === 'combined') &&
      alert.tokenUtilizationPct >= config.thresholdPct) ||
    (config.includeMemoryAlerts !== false && (alert.resourceType === 'memory_budget' || alert.resourceType === 'combined') &&
      alert.memoryUtilizationPct >= config.thresholdPct)
  )
}
