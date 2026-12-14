import { t, type CatalogKey } from './i18n'
/**
 * The error body every tool returns: `{ ok: false, code, message, hint }`.
 * The console reads it instead of printing raw JSON, so an operator sees the
 * code, the message and the next step.
 */
export interface ToolErrorView {
  code: string
  message: string
  hint: string | null
}

/**
 * Turn a tool output string into a readable error, or `null` when the output is
 * not an error body (success payloads, plain text from an older tool).
 */
export function parseToolError(output: string | null | undefined): ToolErrorView | null {
  if (!output || typeof output !== 'string') return null
  const trimmed = output.trim()
  if (!trimmed.startsWith('{')) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const body = parsed as Record<string, unknown>
  if (body.ok !== false) return null
  const code = typeof body.code === 'string' && body.code.trim() ? body.code.trim() : 'TOOL_ERROR'
  const rawMessage = typeof body.message === 'string' && body.message.trim() ? body.message.trim() : t('http.toolErrorNoMessage')
  // The message keeps the `CODE: ` prefix for older log readers; the card shows
  // the code in its own badge, so the prefix is removed here.
  const message = rawMessage.startsWith(`${code}:`) ? rawMessage.slice(code.length + 1).trim() : rawMessage
  const hint = typeof body.hint === 'string' && body.hint.trim() ? body.hint.trim() : null
  return { code, message, hint }
}

/**
 * Roadmap A5: the MCP server speaks English only (its sources are swept for
 * Polish), so the console carries the operator's language for the errors that
 * have a fixed meaning. An unknown code keeps just its message.
 */
const ERROR_NOTES: Record<string, CatalogKey> = {
  GITHUB_TOKEN_MISSING: 'error.pr.github_token_missing',
  PROTECTED_BRANCH: 'error.pr.protected_branch',
  CONFIRM_REQUIRED: 'error.tool.confirm_required',
  BLOCKED_FILES: 'error.pr.blocked_files',
  PUSH_FAILED: 'error.pr.push_failed',
  PR_NOT_FOUND: 'error.pr.not_found',
  NO_REMOTE: 'error.pr.no_remote',
  NO_GITHUB_REMOTE: 'error.pr.no_remote',
  // Roadmap A6: the deploy refusals.
  PLAN_REQUIRED: 'error.deploy.plan_required',
  PLAN_STALE: 'error.deploy.plan_stale',
  PLAN_COMMIT_MISMATCH: 'error.deploy.plan_commit_mismatch',
  DIRTY_TREE: 'error.deploy.dirty_tree',
  CLOUDFLARE_TOKEN_MISSING: 'error.deploy.cloudflare_token_missing',
  CLOUDFLARE_ACCOUNT_MISSING: 'error.deploy.cloudflare_account_missing',
  NO_ASSETS_DIRECTORY: 'error.deploy.no_assets_directory',
  BUILD_FAILED: 'error.deploy.build_failed',
  DEPLOY_FAILED: 'error.deploy.deploy_failed',
  NO_WRANGLER_CONFIG: 'error.deploy.no_assets_directory',
}

export function toolErrorCodeNote(code: string): string | null {
  const key = ERROR_NOTES[code]
  return key ? t(key) : null
}
