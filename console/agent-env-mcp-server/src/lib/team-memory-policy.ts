/**
 * Team memory namespace access policies and change-review workflow (E3).
 * Pure ASCII English, zero external dependencies.
 */
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'

import type { MemoryRecord, MemoryStore } from '../store/memory.js'
import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { CorruptStateFileError, readJsonStateFile } from './json-store.js'
import { withLock } from './lock.js'

export type TeamMemoryRole = 'viewer' | 'contributor' | 'maintainer' | 'admin'
export type TeamMemoryVisibility = 'public' | 'team' | 'restricted'
export type TeamMemoryProposalStatus = 'pending' | 'approved' | 'rejected' | 'auto_approved'

export interface TeamMemoryRule {
  prefix: string
  visibility: TeamMemoryVisibility
  readableRoles: TeamMemoryRole[]
  writableRoles: TeamMemoryRole[]
  requireReviewForRoles: TeamMemoryRole[]
  reviewerRoles: TeamMemoryRole[]
  allowSelfApproval: boolean
}

export interface TeamMemoryProposal {
  id: string
  key: string
  value: string
  tags: string[]
  author: string
  authorRole: TeamMemoryRole
  reason: string
  status: TeamMemoryProposalStatus
  beforeSha256: string | null
  afterSha256: string
  createdAt: string
  decidedAt: string | null
  decidedBy: string | null
  decidedRole: TeamMemoryRole | null
  decisionComment: string | null
}

export interface ProposeMemoryChangeResult {
  ok: boolean
  statusCode: 200 | 201 | 400 | 403
  code: 'direct_allowed' | 'auto_approved' | 'review_required' | 'forbidden_write' | 'invalid_request'
  message: string
  rule: TeamMemoryRule
  proposal?: TeamMemoryProposal
}

export interface ReviewMemoryProposalResult {
  ok: boolean
  statusCode: 200 | 403 | 404 | 409
  code:
    | 'approved'
    | 'rejected'
    | 'proposal_not_found'
    | 'proposal_already_decided'
    | 'reviewer_role_forbidden'
    | 'self_approval_forbidden'
    | 'proposal_base_changed'
  message: string
  proposal?: TeamMemoryProposal
}

interface TeamMemoryGovernanceFileShape {
  schemaVersion: number
  version: 1
  rules: TeamMemoryRule[]
  proposals: TeamMemoryProposal[]
}

const MAX_PROPOSALS = 500
const ALL_ROLES: readonly TeamMemoryRole[] = ['viewer', 'contributor', 'maintainer', 'admin']
const ALL_VISIBILITIES: readonly TeamMemoryVisibility[] = ['public', 'team', 'restricted']

export function isValidTeamMemoryRole(value: unknown): value is TeamMemoryRole {
  return typeof value === 'string' && (ALL_ROLES as readonly string[]).includes(value)
}

function isValidTeamMemoryVisibility(value: unknown): value is TeamMemoryVisibility {
  return typeof value === 'string' && (ALL_VISIBILITIES as readonly string[]).includes(value)
}

function assertRoleList(value: unknown, field: string): TeamMemoryRole[] {
  if (!Array.isArray(value)) {
    throw new Error(`${field} must be an array of valid team memory roles.`)
  }
  for (const role of value) {
    if (!isValidTeamMemoryRole(role)) {
      throw new Error(`Invalid team memory role "${String(role)}" in ${field}.`)
    }
  }
  return [...new Set(value)]
}

export function defaultTeamMemoryRules(): TeamMemoryRule[] {
  return [
    {
      prefix: 'public/',
      visibility: 'public',
      readableRoles: ['viewer', 'contributor', 'maintainer', 'admin'],
      writableRoles: ['contributor', 'maintainer', 'admin'],
      requireReviewForRoles: ['contributor'],
      reviewerRoles: ['maintainer', 'admin'],
      allowSelfApproval: false,
    },
    {
      prefix: 'team/',
      visibility: 'team',
      readableRoles: ['contributor', 'maintainer', 'admin'],
      writableRoles: ['contributor', 'maintainer', 'admin'],
      requireReviewForRoles: ['contributor'],
      reviewerRoles: ['maintainer', 'admin'],
      allowSelfApproval: false,
    },
    {
      prefix: 'security/',
      visibility: 'restricted',
      readableRoles: ['maintainer', 'admin'],
      writableRoles: ['maintainer', 'admin'],
      requireReviewForRoles: ['maintainer'],
      reviewerRoles: ['admin'],
      allowSelfApproval: false,
    },
    {
      prefix: 'restricted/',
      visibility: 'restricted',
      readableRoles: ['maintainer', 'admin'],
      writableRoles: ['maintainer', 'admin'],
      requireReviewForRoles: ['maintainer'],
      reviewerRoles: ['admin'],
      allowSelfApproval: false,
    },
    {
      prefix: '*',
      visibility: 'team',
      readableRoles: ['contributor', 'maintainer', 'admin'],
      writableRoles: ['maintainer', 'admin'],
      requireReviewForRoles: ['contributor'],
      reviewerRoles: ['maintainer', 'admin'],
      allowSelfApproval: false,
    },
  ]
}

function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function resolveRuleForKey(key: string, rules: readonly TeamMemoryRule[]): TeamMemoryRule {
  const cleanKey = key.trim()
  let best: TeamMemoryRule | null = null
  let fallback: TeamMemoryRule | null = null

  for (const rule of rules) {
    if (rule.prefix === '*' || rule.prefix === '') {
      fallback = rule
      continue
    }
    if (cleanKey.startsWith(rule.prefix)) {
      if (!best || rule.prefix.length > best.prefix.length) {
        best = rule
      }
    }
  }

  return (
    best ??
    fallback ?? {
      prefix: '*',
      visibility: 'team',
      readableRoles: ['contributor', 'maintainer', 'admin'],
      writableRoles: ['maintainer', 'admin'],
      requireReviewForRoles: ['contributor'],
      reviewerRoles: ['maintainer', 'admin'],
      allowSelfApproval: false,
    }
  )
}

export function filterVisibleMemoryRecords<T extends { key: string }>(
  records: readonly T[],
  role: TeamMemoryRole,
  rules: readonly TeamMemoryRule[],
): T[] {
  return records.filter((record) => {
    const rule = resolveRuleForKey(record.key, rules)
    return rule.readableRoles.includes(role)
  })
}

export class TeamMemoryGovernanceStore {
  readonly filePath: string
  private readonly lockDir: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'team-memory-governance.json')
    this.lockDir = join(homeDir, '.locks')
  }

  private emptyState(): TeamMemoryGovernanceFileShape {
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      rules: defaultTeamMemoryRules(),
      proposals: [],
    }
  }

  private async readState(): Promise<TeamMemoryGovernanceFileShape> {
    const read = await readJsonStateFile(this.filePath, { store: 'team-memory-governance' })
    if (!read.ok) {
      if (read.corrupt && read.error instanceof CorruptStateFileError) throw read.error
      throw read.error
    }
    if (read.missing || read.value === null) return this.emptyState()
    assertKnownSchema(read.value, this.filePath)
    const parsed = read.value as Partial<TeamMemoryGovernanceFileShape>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return this.emptyState()
    }
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      rules: Array.isArray(parsed.rules) && parsed.rules.length > 0 ? parsed.rules : defaultTeamMemoryRules(),
      proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
    }
  }

  private async writeState(state: TeamMemoryGovernanceFileShape): Promise<void> {
    await ensureDir(this.lockDir)
    const bounded: TeamMemoryGovernanceFileShape = {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      rules: state.rules,
      proposals: state.proposals.slice(-MAX_PROPOSALS),
    }
    await writeFileAtomic(this.filePath, JSON.stringify(bounded, null, 2) + '\n')
  }

  async getRules(): Promise<TeamMemoryRule[]> {
    const state = await this.readState()
    return state.rules
  }

  async setRules(rules: TeamMemoryRule[]): Promise<TeamMemoryRule[]> {
    if (!Array.isArray(rules) || rules.length === 0) {
      throw new Error('At least one team memory namespace rule is required.')
    }
    const seenPrefixes = new Set<string>()
    const cleaned: TeamMemoryRule[] = rules.map((r) => {
      const prefix = typeof r?.prefix === 'string' ? r.prefix.trim() || '*' : '*'
      if (seenPrefixes.has(prefix)) {
        throw new Error(`Duplicate team memory rule prefix "${prefix}".`)
      }
      seenPrefixes.add(prefix)
      if (!isValidTeamMemoryVisibility(r?.visibility)) {
        throw new Error(`Invalid team memory visibility "${String(r?.visibility)}" for prefix "${prefix}".`)
      }
      return {
        prefix,
        visibility: r.visibility,
        readableRoles: assertRoleList(r.readableRoles, `readableRoles (${prefix})`),
        writableRoles: assertRoleList(r.writableRoles, `writableRoles (${prefix})`),
        requireReviewForRoles: assertRoleList(r.requireReviewForRoles, `requireReviewForRoles (${prefix})`),
        reviewerRoles: assertRoleList(r.reviewerRoles, `reviewerRoles (${prefix})`),
        allowSelfApproval: Boolean(r.allowSelfApproval),
      }
    })
    return withLock(this.lockDir, 'team-memory-governance', async () => {
      const state = await this.readState()
      state.rules = cleaned
      await this.writeState(state)
      return cleaned
    })
  }

  async listProposals(status?: TeamMemoryProposalStatus): Promise<TeamMemoryProposal[]> {
    const state = await this.readState()
    const list = status ? state.proposals.filter((p) => p.status === status) : state.proposals
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async snapshot(status?: TeamMemoryProposalStatus, role?: TeamMemoryRole): Promise<{
    rules: TeamMemoryRule[]
    counts: {
      total: number
      pending: number
      approved: number
      rejected: number
      autoApproved: number
    }
    proposals: TeamMemoryProposal[]
  }> {
    const state = await this.readState()
    const visible = role ? filterVisibleMemoryRecords(state.proposals, role, state.rules) : state.proposals
    const counts = {
      total: visible.length,
      pending: 0,
      approved: 0,
      rejected: 0,
      autoApproved: 0,
    }
    for (const p of visible) {
      if (p.status === 'pending') counts.pending += 1
      else if (p.status === 'approved') counts.approved += 1
      else if (p.status === 'rejected') counts.rejected += 1
      else if (p.status === 'auto_approved') counts.autoApproved += 1
    }
    const filtered = status ? visible.filter((p) => p.status === status) : visible
    return {
      rules: state.rules,
      counts,
      proposals: [...filtered].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }
  }

  async proposeChange(input: {
    key: string
    value: string
    tags?: string[]
    author: string
    authorRole: TeamMemoryRole
    reason?: string
    memoryStore: Pick<MemoryStore, 'get' | 'set'>
    applyIfDirect?: boolean
  }): Promise<ProposeMemoryChangeResult> {
    const key = input.key.trim()
    const value = input.value
    const author = input.author.trim() || 'agent'
    const tags = Array.isArray(input.tags) ? input.tags.filter((t) => typeof t === 'string' && t.trim()) : []
    const reason = (input.reason ?? '').trim()

    if (!key || !value.trim()) {
      return {
        ok: false,
        statusCode: 400,
        code: 'invalid_request',
        message: 'Both key and non-empty value are required.',
        rule: resolveRuleForKey(key, defaultTeamMemoryRules()),
      }
    }
    if (!isValidTeamMemoryRole(input.authorRole)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'invalid_request',
        message: `Invalid authorRole "${String(input.authorRole)}".`,
        rule: resolveRuleForKey(key, defaultTeamMemoryRules()),
      }
    }

    return withLock(this.lockDir, 'team-memory-governance', async () => {
      const state = await this.readState()
      const rule = resolveRuleForKey(key, state.rules)

      if (!rule.writableRoles.includes(input.authorRole)) {
        return {
          ok: false,
          statusCode: 403,
          code: 'forbidden_write',
          message: `Role "${input.authorRole}" is not allowed to write memory key "${key}".`,
          rule,
        }
      }

      const existing: MemoryRecord | null = await input.memoryStore.get(key)
      const beforeSha256 = existing ? sha256Text(existing.value) : null
      const afterSha256 = sha256Text(value)
      const now = new Date().toISOString()
      const requiresReview = rule.requireReviewForRoles.includes(input.authorRole)

      if (requiresReview) {
        const proposal: TeamMemoryProposal = {
          id: `mrev_${randomBytes(8).toString('hex')}`,
          key,
          value,
          tags,
          author,
          authorRole: input.authorRole,
          reason,
          status: 'pending',
          beforeSha256,
          afterSha256,
          createdAt: now,
          decidedAt: null,
          decidedBy: null,
          decidedRole: null,
          decisionComment: null,
        }
        state.proposals.push(proposal)
        await this.writeState(state)
        return {
          ok: true,
          statusCode: 201,
          code: 'review_required',
          message: `Change to "${key}" queued for review (${proposal.id}).`,
          rule,
          proposal,
        }
      }

      if (input.applyIfDirect !== false) {
        await input.memoryStore.set(key, value, tags, 'overwrite', {
          author,
          sessionId: 'governance-direct',
        })
        const proposal: TeamMemoryProposal = {
          id: `mrev_${randomBytes(8).toString('hex')}`,
          key,
          value,
          tags,
          author,
          authorRole: input.authorRole,
          reason,
          status: 'auto_approved',
          beforeSha256,
          afterSha256,
          createdAt: now,
          decidedAt: now,
          decidedBy: author,
          decidedRole: input.authorRole,
          decisionComment: 'Applied directly by authorized role.',
        }
        state.proposals.push(proposal)
        await this.writeState(state)
        return {
          ok: true,
          statusCode: 200,
          code: 'auto_approved',
          message: `Change to "${key}" applied directly.`,
          rule,
          proposal,
        }
      }

      return {
        ok: true,
        statusCode: 200,
        code: 'direct_allowed',
        message: `Role "${input.authorRole}" may write "${key}" without review.`,
        rule,
      }
    })
  }

  async reviewProposal(input: {
    proposalId: string
    reviewer: string
    reviewerRole: TeamMemoryRole
    decision: 'approve' | 'reject'
    comment?: string
    memoryStore: Pick<MemoryStore, 'get' | 'set'>
  }): Promise<ReviewMemoryProposalResult> {
    const reviewer = input.reviewer.trim() || 'operator'
    const comment = (input.comment ?? '').trim() || null

    return withLock(this.lockDir, 'team-memory-governance', async () => {
      const state = await this.readState()
      const proposal = state.proposals.find((p) => p.id === input.proposalId.trim())
      if (!proposal) {
        return {
          ok: false,
          statusCode: 404,
          code: 'proposal_not_found',
          message: `Proposal "${input.proposalId}" was not found.`,
        }
      }
      if (proposal.status !== 'pending') {
        return {
          ok: false,
          statusCode: 409,
          code: 'proposal_already_decided',
          message: `Proposal "${proposal.id}" was already ${proposal.status}.`,
          proposal,
        }
      }

      const rule = resolveRuleForKey(proposal.key, state.rules)
      if (!isValidTeamMemoryRole(input.reviewerRole) || !rule.reviewerRoles.includes(input.reviewerRole)) {
        return {
          ok: false,
          statusCode: 403,
          code: 'reviewer_role_forbidden',
          message: `Role "${input.reviewerRole}" is not allowed to review "${proposal.key}".`,
          proposal,
        }
      }

      if (
        input.decision === 'approve' &&
        reviewer.trim().toLowerCase() === proposal.author.trim().toLowerCase() &&
        !rule.allowSelfApproval
      ) {
        return {
          ok: false,
          statusCode: 409,
          code: 'self_approval_forbidden',
          message: `Author "${reviewer}" cannot self-approve proposal "${proposal.id}".`,
          proposal,
        }
      }

      if (input.decision === 'approve') {
        // The queued value was reviewed against the note that existed when the
        // proposal was created. If the note changed since then, applying the
        // stale value would silently overwrite newer content; keep the proposal
        // pending so the author can rebase it on the current note.
        const current = await input.memoryStore.get(proposal.key)
        const currentSha256 = current ? sha256Text(current.value) : null
        if (currentSha256 !== proposal.beforeSha256) {
          return {
            ok: false,
            statusCode: 409,
            code: 'proposal_base_changed',
            message: `Note "${proposal.key}" changed after proposal "${proposal.id}" was created. Re-queue the change against the current value.`,
            proposal,
          }
        }
      }

      const now = new Date().toISOString()
      if (input.decision === 'approve') {
        await input.memoryStore.set(proposal.key, proposal.value, proposal.tags, 'overwrite', {
          author: proposal.author,
          sessionId: 'governance-review',
        })
        proposal.status = 'approved'
      } else {
        proposal.status = 'rejected'
      }
      proposal.decidedAt = now
      proposal.decidedBy = reviewer
      proposal.decidedRole = input.reviewerRole
      proposal.decisionComment = comment
      await this.writeState(state)

      return {
        ok: true,
        statusCode: 200,
        code: input.decision === 'approve' ? 'approved' : 'rejected',
        message: `Proposal "${proposal.id}" ${proposal.status}.`,
        proposal,
      }
    })
  }
}
