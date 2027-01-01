import { __t, type CatalogKey } from './i18n'

const REASON_KEYS: Record<string, CatalogKey> = {
  'call refused by per-token period budget before execution; no payload was measured':
    'costs.budget.reason.perTokenPeriodBudget',
}

/* Server reason codes are English; show the localized sentence when we know it. */
export function localizeMeasurementReason(reason: string | null | undefined): string {
  if (!reason) return ''
  const key = REASON_KEYS[reason.trim()]
  if (!key) return reason
  try {
    return __t(key)
  } catch {
    return reason
  }
}
