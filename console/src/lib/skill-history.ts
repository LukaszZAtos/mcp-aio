import type { SkillRunFailureReason } from '../../agent-env-mcp-server/src/lib/skill-run'
import type { CatalogKey } from './i18n'

const reasonLabels = {
  no_calls: 'skills.history.noCalls',
  tool_error: 'skills.history.toolError',
  run_error: 'skills.history.runError',
  step_limit: 'skills.history.steps',
  duration_limit: 'skills.history.duration',
  user_cancelled: 'skills.history.cancelled',
  token_budget_exceeded: 'skills.history.tokens',
} satisfies Record<SkillRunFailureReason, CatalogKey>

// Only display known labels. A newer server may have additional reason codes.
export function skillHistory(recent: unknown): { at: string | null; labels: CatalogKey[] }[] {
  if (!Array.isArray(recent)) return []
  return recent.slice(-10).reverse().flatMap(run => {
    if (!run || typeof run.successful !== 'boolean') return []
    const at = typeof run.at === 'string' && Number.isFinite(Date.parse(run.at)) ? run.at : null
    if (run.successful) return [{ at, labels: ['skills.history.success' as const] }]
    const labels = new Set<CatalogKey>()
    for (const reason of Array.isArray(run.reasons) ? run.reasons : []) {
      labels.add(typeof reason === 'string' && Object.hasOwn(reasonLabels, reason)
        ? reasonLabels[reason as SkillRunFailureReason]
        : 'skills.history.failed')
    }
    if (!labels.size) labels.add('skills.history.failed')
    return [{ at, labels: [...labels] }]
  })
}
