import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { basename, resolve } from 'node:path'

import type { Config } from '../../agent-env-mcp-server/src/config.js'
import type { GitService } from '../../agent-env-mcp-server/src/git/service.js'
import { resolveWorkspaceRoots } from '../../agent-env-mcp-server/src/lib/workspace-roots.js'
import { workspaceProbe } from './workspace-probe.js'

const SHA40_RE = /^[a-f0-9]{40}$/i

export interface AllowedProjectEntry {
  projectId: string
  alias: string
  isPrimary: boolean
  state: string
  revision: string | null
  hasGit: boolean
}

export interface CallerIdentity {
  tokenId: string
  label: string
  role: string
  scopes: string[]
  mcpProfile?: string | null
}

export interface ProjectBindingDiagnosis {
  attempt: string
  checkedAt: string
  client: string | null
  account: {
    tokenId: string
    label: string
    role: string
    mcpProfile: string | null
  }
  project: {
    projectId: string | null
    alias: string | null
    isPrimary: boolean
    state: string
    revision: string | null
    expectedRevision: string | null
  }
  permissions: {
    canWrite: boolean
    missingScopes: string[]
    missingTools: string[]
  }
  bindingToken: string | null
  ready: boolean
  remediation: string | null
}

export type WriteBindingReason =
  | 'ok'
  | 'project_not_allowed'
  | 'workspace_not_ready'
  | 'revision_mismatch'
  | 'binding_mismatch'
  | 'missing_write_scope'

export interface WriteBindingVerification {
  ok: boolean
  attempt: string
  reason: WriteBindingReason
  projectId: string
  revision: string | null
  remediation: string | null
}

export function projectRootId(canonicalPath: string): string {
  return 'proj_' + createHash('sha256').update(resolve(canonicalPath)).digest('hex').slice(0, 12)
}

export async function resolveCanonicalRoot(rootPath: string): Promise<string> {
  return realpath(rootPath).catch(() => resolve(rootPath))
}

export function computeBindingToken(accountTokenId: string, projectId: string, revision: string | null): string {
  return createHash('sha256')
    .update(`${accountTokenId}\0${projectId}\0${revision ?? 'none'}`)
    .digest('hex')
    .slice(0, 32)
}

function constantTimeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase(), 'utf8')
  const bufB = Buffer.from(b.toLowerCase(), 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function hasScope(callerScopes: string[], required: string): boolean {
  return callerScopes.includes(required) || callerScopes.includes('admin')
}

async function probeForRoot(config: Config, canonicalPath: string, expectedRevision?: string) {
  const { GitService } = await import('../../agent-env-mcp-server/src/git/service.js')
  const git = new GitService({ ...config, workspaceDir: canonicalPath })
  return workspaceProbe(canonicalPath, () => git.log(1), expectedRevision)
}

interface InternalProjectRoot {
  projectId: string
  alias: string
  canonicalPath: string
  isPrimary: boolean
}

async function resolveAllowedProjectRoots(config: Config): Promise<InternalProjectRoot[]> {
  const primaryCanonical = await resolveCanonicalRoot(config.workspaceDir)
  const rawRoots = resolveWorkspaceRoots(config, 'workspace')
  const seen = new Set<string>()
  const aliasCounts = new Map<string, number>()
  const out: InternalProjectRoot[] = []

  for (const raw of rawRoots) {
    const canonicalPath = await resolveCanonicalRoot(raw)
    if (seen.has(canonicalPath)) continue
    seen.add(canonicalPath)
    const baseAlias = basename(canonicalPath) || 'workspace'
    const count = (aliasCounts.get(baseAlias) ?? 0) + 1
    aliasCounts.set(baseAlias, count)
    out.push({
      projectId: projectRootId(canonicalPath),
      alias: count === 1 ? baseAlias : `${baseAlias} (${count})`,
      canonicalPath,
      isPrimary: canonicalPath === primaryCanonical,
    })
  }
  return out
}

function remediationForBlocker(
  state: string,
  missingScopes: string[],
  missingTools: string[],
): string | null {
  switch (state) {
    case 'project_not_allowed':
      return 'Select an allowed projectId from GET /api/workspace/projects.'
    case 'empty':
      return 'Populate the selected workspace or choose a non-empty project from GET /api/workspace/projects.'
    case 'unreadable':
      return 'Check filesystem read permissions for the configured workspace root.'
    case 'noRepo':
      return 'Initialize a Git repository in the selected workspace or choose a Git-backed project.'
    case 'noHead':
      return 'Create an initial Git commit in the selected workspace so HEAD resolves to a 40-char SHA.'
    case 'mismatch':
      return 'Workspace HEAD changed; re-read project status and confirm the current revision before writing.'
    case 'gitError':
      return 'Inspect Git repository health in the selected workspace and retry.'
    default:
      break
  }
  if (missingScopes.length > 0) {
    return `Mint or elevate a token with missing scope(s): ${missingScopes.join(', ')}.`
  }
  if (missingTools.length > 0) {
    return `Switch to a profile or token that exposes missing tool(s): ${missingTools.join(', ')}.`
  }
  return null
}

/**
 * List allowed workspace roots using opaque projectId + disambiguated basename
 * alias only (never exposing raw host absolute paths).
 */
export async function listAllowedProjects(
  config: Config,
): Promise<{ primaryProjectId: string; projects: AllowedProjectEntry[] }> {
  const roots = await resolveAllowedProjectRoots(config)
  const projects: AllowedProjectEntry[] = []
  let primaryProjectId = ''

  for (const root of roots) {
    const probe = await probeForRoot(config, root.canonicalPath)
    const revision = 'revision' in probe && typeof probe.revision === 'string' ? probe.revision : null
    if (root.isPrimary) primaryProjectId = root.projectId
    projects.push({
      projectId: root.projectId,
      alias: root.alias,
      isPrimary: root.isPrimary,
      state: probe.state,
      revision,
      hasGit: revision !== null || probe.state === 'noHead',
    })
  }
  if (!primaryProjectId && projects[0]) {
    primaryProjectId = projects[0].projectId
  }
  return { primaryProjectId, projects }
}

export async function resolveAllowedProjectPath(
  config: Config,
  projectId: string,
): Promise<string | null> {
  const roots = await resolveAllowedProjectRoots(config)
  const match = roots.find((r) => r.projectId === projectId)
  return match?.canonicalPath ?? null
}

export async function diagnoseProjectBinding(opts: {
  config: Config
  caller: CallerIdentity
  projectId?: string
  expectedRevision?: string
  client?: string
  requiredScopes?: string[]
  requiredTools?: string[]
  advertisedTools?: string[]
}): Promise<ProjectBindingDiagnosis> {
  const attempt = randomUUID()
  const checkedAt = new Date().toISOString()
  const requiredScopes = (opts.requiredScopes ?? ['memory:read']).filter((s) => s.trim().length > 0)
  const requiredTools = (opts.requiredTools ?? []).filter((t) => t.trim().length > 0)
  const missingScopes = requiredScopes.filter((s) => !hasScope(opts.caller.scopes, s))
  const advertisedSet = opts.advertisedTools ? new Set(opts.advertisedTools) : null
  const missingTools = advertisedSet ? requiredTools.filter((t) => !advertisedSet.has(t)) : []
  const canWrite = hasScope(opts.caller.scopes, 'memory:write')
  const expectedRevision = opts.expectedRevision ? opts.expectedRevision.toLowerCase() : null

  const account = {
    tokenId: opts.caller.tokenId,
    label: opts.caller.label,
    role: opts.caller.role,
    mcpProfile: opts.caller.mcpProfile ?? null,
  }

  const roots = await resolveAllowedProjectRoots(opts.config)
  const target = opts.projectId
    ? roots.find((r) => r.projectId === opts.projectId)
    : roots.find((r) => r.isPrimary) ?? roots[0]

  if (!target) {
    return {
      attempt,
      checkedAt,
      client: opts.client ?? null,
      account,
      project: {
        projectId: opts.projectId ?? null,
        alias: null,
        isPrimary: false,
        state: 'project_not_allowed',
        revision: null,
        expectedRevision,
      },
      permissions: { canWrite, missingScopes, missingTools },
      bindingToken: null,
      ready: false,
      remediation: remediationForBlocker('project_not_allowed', missingScopes, missingTools),
    }
  }

  const probe = await probeForRoot(opts.config, target.canonicalPath, expectedRevision ?? undefined)
  const revision = 'revision' in probe && typeof probe.revision === 'string' ? probe.revision : null
  const healthyProject = probe.state === 'detected' || probe.state === 'match'
  const ready = healthyProject && missingScopes.length === 0 && missingTools.length === 0
  const bindingToken = healthyProject
    ? computeBindingToken(opts.caller.tokenId, target.projectId, revision)
    : null

  return {
    attempt,
    checkedAt,
    client: opts.client ?? null,
    account,
    project: {
      projectId: target.projectId,
      alias: target.alias,
      isPrimary: target.isPrimary,
      state: probe.state,
      revision,
      expectedRevision,
    },
    permissions: { canWrite, missingScopes, missingTools },
    bindingToken,
    ready,
    remediation: remediationForBlocker(probe.state, missingScopes, missingTools),
  }
}

export async function verifyWriteBinding(opts: {
  config: Config
  caller: CallerIdentity
  projectId: string
  expectedRevision?: string
  bindingToken?: string
  requiredScopes?: string[]
}): Promise<WriteBindingVerification> {
  const attempt = randomUUID()
  const requiredScopes = (opts.requiredScopes ?? ['memory:write']).filter((s) => s.trim().length > 0)
  const missingScopes = requiredScopes.filter((s) => !hasScope(opts.caller.scopes, s))

  // Re-resolve the allowlist fresh from disk on every write verification.
  const roots = await resolveAllowedProjectRoots(opts.config)
  const target = roots.find((r) => r.projectId === opts.projectId)
  if (!target) {
    return {
      ok: false,
      attempt,
      reason: 'project_not_allowed',
      projectId: opts.projectId,
      revision: null,
      remediation: remediationForBlocker('project_not_allowed', [], []),
    }
  }

  const probe = await probeForRoot(opts.config, target.canonicalPath)
  const revision = 'revision' in probe && typeof probe.revision === 'string' ? probe.revision : null
  if (probe.state !== 'detected' && probe.state !== 'match') {
    return {
      ok: false,
      attempt,
      reason: 'workspace_not_ready',
      projectId: opts.projectId,
      revision,
      remediation: remediationForBlocker(probe.state, [], []),
    }
  }

  if (missingScopes.length > 0) {
    return {
      ok: false,
      attempt,
      reason: 'missing_write_scope',
      projectId: opts.projectId,
      revision,
      remediation: remediationForBlocker('detected', missingScopes, []),
    }
  }

  if (opts.expectedRevision) {
    const normalized = opts.expectedRevision.toLowerCase()
    if (!SHA40_RE.test(normalized) || !revision || !constantTimeHexEqual(revision, normalized)) {
      return {
        ok: false,
        attempt,
        reason: 'revision_mismatch',
        projectId: opts.projectId,
        revision,
        remediation: remediationForBlocker('mismatch', [], []),
      }
    }
  }

  if (opts.bindingToken) {
    const expectedToken = computeBindingToken(opts.caller.tokenId, opts.projectId, revision)
    if (!constantTimeHexEqual(opts.bindingToken, expectedToken)) {
      return {
        ok: false,
        attempt,
        reason: 'binding_mismatch',
        projectId: opts.projectId,
        revision,
        remediation: 'Re-run GET /api/workspace/binding for the target project and verify its projectId and HEAD before retrying.',
      }
    }
  }

  return {
    ok: true,
    attempt,
    reason: 'ok',
    projectId: opts.projectId,
    revision,
    remediation: null,
  }
}
