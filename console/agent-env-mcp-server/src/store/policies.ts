import { createHash, randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { redactText } from '../lib/redact.js'
import { withLock } from '../lib/lock.js'

/**
 * `observe` is the shadow mode: the call goes through, but the outcome ledger records that a rule
 * would have stopped it. Without it, rolling out a new deny rule means either blocking traffic
 * blind or not writing the rule at all.
 */
export type PolicyAction = 'allow' | 'observe' | 'require_approval' | 'deny'
export type RiskLevel = 'low' | 'medium' | 'high'

export interface ToolPolicyRule {
  id: string
  toolPattern: string
  riskLevel: RiskLevel
  action: PolicyAction
  description: string
  /** Optional condition: e.g. only mutating HTTP methods, git mutations, or workspace writes. */
  matchCondition?: 'always' | 'http_mutating' | 'workspace_write' | 'git_mutating'
  /**
   * Optional regular expression tested against the canonical JSON of the call arguments.
   * This is what makes a rule argument-aware: "deny fs_write" is coarse, "deny fs_write whose
   * path is under .env" is the rule an operator actually wants. An invalid expression never
   * matches — it can neither start denying unrelated calls nor silently allow the ones it was
   * meant to stop, because the rule simply does not apply (upsert rejects it outright).
   */
  argPattern?: string
  updatedAt: string
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired'

export interface ApprovalRequestRecord {
  id: string
  runId: string | null
  sessionId: string
  agent: string
  tool: string
  target: string
  argsSummary: string
  /** Canonical SHA-256 hash of { tool, target, args } — changing any arg invalidates prior consent. */
  paramsHash: string
  riskLevel: RiskLevel
  reason: string
  status: ApprovalStatus
  createdAt: string
  expiresAt: string
  decidedAt: string | null
  decidedBy: string | null
  decisionNote: string | null
  consumedAt: string | null
}

interface PoliciesFile {
  version: 1
  rules: ToolPolicyRule[]
}

interface ApprovalsFile {
  version: 1
  approvals: ApprovalRequestRecord[]
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(',')}}`
}

export function computeParamsHash(tool: string, target: string, args: unknown): string {
  return createHash('sha256').update(canonicalStringify({ tool, target, args })).digest('hex')
}

export function extractToolTarget(tool: string, args: Record<string, unknown>): string {
  if (typeof args.command === 'string') return args.command.slice(0, 160)
  if (typeof args.serverId === 'string' && typeof args.toolName === 'string') return `${args.serverId}/${args.toolName}`
  if (typeof args.database === 'string') return args.database
  if (typeof args.projectName === 'string') return args.projectName
  if (typeof args.branch === 'string') return args.branch
  if (typeof args.path === 'string') return args.path
  if (typeof args.url === 'string') return args.url
  if (typeof args.slug === 'string') return args.slug
  if (typeof args.name === 'string') return args.name
  if (typeof args.key === 'string') return args.key
  if (typeof args.id === 'string') return args.id
  return tool
}

export function defaultPolicyRules(): ToolPolicyRule[] {
  const now = '2026-01-01T00:00:00.000Z'
  return [
    {
      id: 'pol_sandbox_exec',
      toolPattern: 'sandbox_exec',
      riskLevel: 'high',
      action: 'require_approval',
      description: 'Running shell commands in the sandbox or workspace requires parameter approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_destructive_delete',
      toolPattern: 'fs_delete,skill_delete,memory_delete,sandbox_reset,app_remove,secret_remove,snapshot_restore',
      riskLevel: 'high',
      action: 'require_approval',
      description:
        'Irreversible deletion or overwriting of files, skills, memory, secrets and snapshots requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_http_mutating',
      toolPattern: 'http_request',
      riskLevel: 'medium',
      action: 'require_approval',
      description: 'External state-changing HTTP requests (POST, PUT, PATCH, DELETE) require target approval.',
      matchCondition: 'http_mutating',
      updatedAt: now,
    },
    {
      id: 'pol_app_deploy',
      toolPattern: 'app_deploy',
      riskLevel: 'high',
      action: 'require_approval',
      description: 'Building and publishing application containers requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_cloudflare_pages',
      toolPattern: 'pages_deploy,pages_delete',
      riskLevel: 'high',
      action: 'require_approval',
      description: 'Publishing and deleting projects or deployments on Cloudflare Pages requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_git_mutations',
      toolPattern: 'git_commit,git_branch',
      riskLevel: 'high',
      action: 'require_approval',
      description: 'Committing Git changes and creating, switching or deleting branches requires operator approval.',
      matchCondition: 'git_mutating',
      updatedAt: now,
    },
    {
      id: 'pol_sqlite_write',
      toolPattern: 'db_execute',
      riskLevel: 'medium',
      action: 'require_approval',
      description:
        'SQLite write and schema change operations (INSERT, UPDATE, DELETE, CREATE, ALTER) require operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_automations',
      toolPattern: 'cron_create,cron_delete,cron_toggle,webhook_create,webhook_delete',
      riskLevel: 'medium',
      action: 'require_approval',
      description: 'Creating, switching and deleting cron schedules and webhooks requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_dojo_scheduler',
      toolPattern: 'dojo_schedule_create,dojo_schedule_toggle,dojo_schedule_run_now,dojo_schedule_delete',
      riskLevel: 'medium',
      action: 'require_approval',
      description:
        'Registering, switching, manually triggering and deleting recurring Dojo background tasks requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_mcp_bridge',
      toolPattern: 'mcp_bridge_add,mcp_bridge_remove,mcp_bridge_call,mcp_catalog_install',
      riskLevel: 'high',
      action: 'require_approval',
      description: 'Registering (including installing a catalogue preset), removing and calling tools on external MCP servers requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_mcp_bridge_native',
      toolPattern: 'mcp_bridge_toggle,bridge_*',
      riskLevel: 'high',
      action: 'require_approval',
      description:
        'Switching the MCP bridge and direct calls to natively mounted bridge_* tools require operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_mcp_bridge_repin',
      toolPattern: 'mcp_bridge_repin',
      riskLevel: 'high',
      action: 'require_approval',
      description:
        'Zatwierdzanie nowych hashy SHA-256 i zdejmowanie kwarantanny ze zmienionego serwera MCP (Re-pin) wymaga zgody operatora.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_workflows',
      toolPattern: 'workflow_save,workflow_run,workflow_delete',
      riskLevel: 'medium',
      action: 'require_approval',
      description: 'Saving, running and deleting multi-step workflow pipelines requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_processes',
      toolPattern: 'process_start,process_stop',
      riskLevel: 'high',
      action: 'require_approval',
      description: 'Starting and stopping long-running background processes requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_goal_delete',
      toolPattern: 'goal_delete',
      riskLevel: 'high',
      action: 'require_approval',
      description:
        'Deleting defined goals with their verification criteria and progress log requires operator approval.',
      matchCondition: 'always',
      updatedAt: now,
    },
    {
      id: 'pol_readonly_tools',
      toolPattern: '*',
      riskLevel: 'low',
      action: 'allow',
      description: 'Default rule for safe read, memory, task and trace analysis operations.',
      matchCondition: 'always',
      updatedAt: now,
    },
  ]
}

/** Sort object keys recursively so the same call always produces the same signature. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
}

/** Canonical argument signature a rule's `argPattern` is matched against. */
export function argsSignature(args: Record<string, unknown> | undefined): string {
  return canonicalJson(args ?? {})
}

/** Returns an error message, or null when the pattern compiles. Used by upsert validation. */
export function validateArgPattern(pattern: string): string | null {
  if (!pattern.trim()) return 'argPattern cannot be empty.'
  if (pattern.length > 400) return 'argPattern is longer than 400 characters.'
  try {
    new RegExp(pattern)
    return null
  } catch (error) {
    return `argPattern is not a valid regular expression: ${error instanceof Error ? error.message : String(error)}`
  }
}

function matchesArgPattern(pattern: string | undefined, args: Record<string, unknown> | undefined): boolean {
  if (!pattern) return true
  try {
    return new RegExp(pattern).test(argsSignature(args))
  } catch {
    // A broken expression in a hand-edited file must not widen the rule it belongs to.
    return false
  }
}

function matchesPattern(pattern: string, toolName: string): boolean {
  if (pattern.trim() === '*') return true
  const parts = pattern
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  for (const part of parts) {
    if (part === toolName) return true
    if (part.endsWith('*') && toolName.startsWith(part.slice(0, -1))) return true
  }
  return false
}

/**
 * Built-in rules encode the safety floor: irreversible deletes, deploys, git mutations.
 * They are ordered before operator rules on purpose, so a custom `allow` can never silently
 * outrank them, and two writes are refused outright: deleting a built-in rule, and making one
 * more permissive than the store shipped it (hardening is fine, relaxing is not).
 */
export function isSystemRuleId(id: string): boolean {
  return defaultPolicyRules().some((r) => r.id === id)
}

// Order used by the write guard: `observe` sits between "let it run" and "ask a human", because
// turning a blocking rule into a shadow rule is exactly the kind of quiet relaxation to refuse.
const ACTION_STRICTNESS: Record<PolicyAction, number> = { allow: 0, observe: 1, require_approval: 2, deny: 3 }

export function isWeakening(current: ToolPolicyRule, next: { action: PolicyAction; toolPattern: string }): boolean {
  if (next.toolPattern !== current.toolPattern) return true
  return ACTION_STRICTNESS[next.action] < ACTION_STRICTNESS[current.action]
}

export class PolicyStore {
  private readonly policiesFile: string
  private readonly approvalsFile: string

  constructor(policiesFile: string, approvalsFile: string) {
    this.policiesFile = policiesFile
    this.approvalsFile = approvalsFile
  }

  private get lockDir(): string {
    return join(dirname(this.policiesFile), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.policiesFile))
    await ensureDir(dirname(this.approvalsFile))
    const raw = await readTextFile(this.policiesFile)
    if (!raw) {
      await this.saveRules(defaultPolicyRules())
      return
    }
    try {
      const parsed = JSON.parse(raw) as Partial<PoliciesFile> | null
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.rules)) {
        await this.saveRules(defaultPolicyRules())
        return
      }
      // Backfill newly introduced system rules before '*' without overwriting operator edits
      const existingIds = new Set(parsed.rules.map((r) => r.id))
      const missingDefaults = defaultPolicyRules().filter((r) => r.toolPattern !== '*' && !existingIds.has(r.id))
      if (missingDefaults.length > 0) {
        const nextRules = [...parsed.rules]
        const starIdx = nextRules.findIndex((r) => r.toolPattern === '*')
        if (starIdx >= 0) nextRules.splice(starIdx, 0, ...missingDefaults)
        else nextRules.push(...missingDefaults)
        await this.saveRules(nextRules)
      }
    } catch {
      await this.saveRules(defaultPolicyRules())
    }
  }

  async listRules(): Promise<ToolPolicyRule[]> {
    await this.init()
    const raw = await readTextFile(this.policiesFile)
    if (!raw) return defaultPolicyRules()
    try {
      const parsed = JSON.parse(raw) as Partial<PoliciesFile> | null
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.rules) || parsed.rules.length === 0) {
        return defaultPolicyRules()
      }
      return parsed.rules
    } catch {
      return defaultPolicyRules()
    }
  }

  private async saveRules(rules: ToolPolicyRule[]): Promise<void> {
    const payload: PoliciesFile = { version: 1, rules }
    await writeFileAtomic(this.policiesFile, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async upsertRule(rule: Omit<ToolPolicyRule, 'updatedAt'>): Promise<ToolPolicyRule> {
    // Fail at write time, not at call time: a rule saved with a broken expression looks
    // armed in every listing while it matches nothing.
    if (rule.argPattern !== undefined) {
      const problem = validateArgPattern(rule.argPattern)
      if (problem) throw new Error(problem)
    }
    return withLock(this.lockDir, 'policies', async () => {
      const rules = await this.listRules()
      const updated: ToolPolicyRule = {
        ...rule,
        updatedAt: new Date().toISOString(),
      }
      const idx = rules.findIndex((r) => r.id === rule.id)
      if (idx >= 0) {
        rules[idx] = updated
      } else {
        // Insert before catch-all '*'
        const starIdx = rules.findIndex((r) => r.toolPattern === '*')
        if (starIdx >= 0) rules.splice(starIdx, 0, updated)
        else rules.push(updated)
      }
      await this.saveRules(rules)
      return updated
    })
  }

  /**
   * The write path used by the MCP tool. An agent may harden a built-in rule (that is what the
   * self-improvement flows do) but not relax one: `pol_destructive_delete` turning into `allow`
   * would delete the safety floor while the caller sees a successful write. The admin HTTP API
   * keeps using `upsertRule`, because an operator relaxing a rule on purpose is a decision, not
   * an accident.
   */
  async upsertAgentRule(rule: Omit<ToolPolicyRule, 'updatedAt'>): Promise<ToolPolicyRule> {
    if (isSystemRuleId(rule.id)) {
      const current = (await this.listRules()).find((r) => r.id === rule.id)
      if (current && isWeakening(current, rule)) {
        throw new Error(
          `rule "${rule.id}" is built in: a write may harden it, not relax it (current ${current.action} on ${current.toolPattern})`,
        )
      }
    }
    return this.upsertRule(rule)
  }

  async deleteRule(id: string): Promise<{ deleted: boolean; rule: ToolPolicyRule | null }> {
    if (isSystemRuleId(id)) {
      throw new Error(
        `rule "${id}" is built in and cannot be deleted through the store API; narrow it with a new rule instead`,
      )
    }
    return withLock(this.lockDir, 'policies', async () => {
      const rules = await this.listRules()
      const idx = rules.findIndex((r) => r.id === id)
      if (idx < 0) return { deleted: false, rule: null }
      const removed = rules.splice(idx, 1)[0] ?? null
      await this.saveRules(rules)
      return { deleted: true, rule: removed }
    })
  }

  evaluateRulesPure(
    rules: ToolPolicyRule[],
    tool: string,
    args: Record<string, unknown>,
  ): {
    action: PolicyAction
    riskLevel: RiskLevel
    rule: ToolPolicyRule
    target: string
    paramsHash: string
  } {
    const target = extractToolTarget(tool, args)
    const paramsHash = computeParamsHash(tool, target, args)

    for (const rule of rules) {
      if (!matchesPattern(rule.toolPattern, tool)) continue
      if (rule.matchCondition === 'http_mutating') {
        const method = typeof args.method === 'string' ? args.method.toUpperCase() : 'GET'
        if (method === 'GET' || method === 'HEAD') continue
      }
      if (rule.matchCondition === 'git_mutating' && tool === 'git_branch') {
        const action = typeof args.action === 'string' ? args.action.toLowerCase() : 'list'
        if (action === 'list') continue
      }
      if (rule.matchCondition === 'workspace_write') {
        const mutatingFs = ['fs_write', 'fs_edit', 'fs_delete']
        if (!mutatingFs.includes(tool) && args.workdir !== 'workspace') continue
      }
      if (!matchesArgPattern(rule.argPattern, args)) continue
      return {
        action: rule.action,
        riskLevel: rule.riskLevel,
        rule,
        target,
        paramsHash,
      }
    }

    const fallback = defaultPolicyRules().at(-1)!
    return {
      action: 'allow',
      riskLevel: 'low',
      rule: fallback,
      target,
      paramsHash,
    }
  }

  async evaluateToolCall(
    tool: string,
    args: Record<string, unknown>,
  ): Promise<{
    action: PolicyAction
    riskLevel: RiskLevel
    rule: ToolPolicyRule
    target: string
    paramsHash: string
  }> {
    const rules = await this.listRules()
    return this.evaluateRulesPure(rules, tool, args)
  }

  async simulateWhatIf(input: {
    draftRules?: Array<Omit<ToolPolicyRule, 'updatedAt'> & { updatedAt?: string }>
    scenarios: Array<{
      label?: string
      tool: string
      args?: Record<string, unknown>
    }>
    historicalTraces?: Array<{
      id: string
      ts: string
      sessionId: string
      tool?: string
      args?: string
    }>
  }): Promise<{
    simulatedAt: string
    hypotheticalRulesCount: number
    scenarioOutcomes: Array<{
      index: number
      label: string
      tool: string
      target: string
      paramsHash: string
      live: {
        action: PolicyAction
        riskLevel: RiskLevel
        ruleId: string
        ruleDescription: string
      }
      hypothetical: {
        action: PolicyAction
        riskLevel: RiskLevel
        ruleId: string
        ruleDescription: string
      }
      changed: boolean
    }>
    historicalBacktest: {
      evaluatedCalls: number
      changedCallsCount: number
      newlyBlockedCount: number
      newlyRequiringApprovalCount: number
      newlyAllowedCount: number
      sampleChanges: Array<{
        traceId: string
        ts: string
        sessionId: string
        tool: string
        target: string
        liveAction: PolicyAction
        hypotheticalAction: PolicyAction
        matchedRuleId: string
      }>
    }
  }> {
    const liveRules = await this.listRules()
    const nowIso = new Date().toISOString()

    // Merge draftRules onto liveRules (matching id updates in place; new id inserts before catch-all '*')
    let hypotheticalRules: ToolPolicyRule[]
    if (input.draftRules && input.draftRules.length > 0) {
      hypotheticalRules = liveRules.map((r) => ({ ...r }))
      for (const draft of input.draftRules) {
        const normalized: ToolPolicyRule = {
          id: draft.id,
          toolPattern: draft.toolPattern,
          riskLevel: draft.riskLevel,
          action: draft.action,
          description: draft.description,
          matchCondition: draft.matchCondition ?? 'always',
          // Keep every optional field, otherwise a draft rule silently loses the part that
          // makes it precise (argPattern) and the simulator previews a different rule than
          // the one that would be saved.
          ...(draft.argPattern === undefined ? {} : { argPattern: draft.argPattern }),
          updatedAt: draft.updatedAt ?? nowIso,
        }
        const existingIdx = hypotheticalRules.findIndex((r) => r.id === normalized.id)
        if (existingIdx >= 0) {
          hypotheticalRules[existingIdx] = normalized
        } else {
          const starIdx = hypotheticalRules.findIndex((r) => r.toolPattern === '*')
          if (starIdx >= 0) hypotheticalRules.splice(starIdx, 0, normalized)
          else hypotheticalRules.push(normalized)
        }
      }
    } else {
      hypotheticalRules = liveRules
    }

    const scenarioOutcomes = input.scenarios.map((sc, idx) => {
      const safeArgs = sc.args && typeof sc.args === 'object' && !Array.isArray(sc.args) ? sc.args : {}
      const liveEval = this.evaluateRulesPure(liveRules, sc.tool, safeArgs)
      const hypoEval = this.evaluateRulesPure(hypotheticalRules, sc.tool, safeArgs)
      return {
        index: idx,
        label: sc.label?.trim() || `${sc.tool}`,
        tool: sc.tool,
        target: redactText(hypoEval.target),
        paramsHash: hypoEval.paramsHash,
        live: {
          action: liveEval.action,
          riskLevel: liveEval.riskLevel,
          ruleId: liveEval.rule.id,
          ruleDescription: liveEval.rule.description,
        },
        hypothetical: {
          action: hypoEval.action,
          riskLevel: hypoEval.riskLevel,
          ruleId: hypoEval.rule.id,
          ruleDescription: hypoEval.rule.description,
        },
        changed: liveEval.action !== hypoEval.action || liveEval.rule.id !== hypoEval.rule.id,
      }
    })

    let evaluatedCalls = 0
    let changedCallsCount = 0
    let newlyBlockedCount = 0
    let newlyRequiringApprovalCount = 0
    let newlyAllowedCount = 0
    const sampleChanges: Array<{
      traceId: string
      ts: string
      sessionId: string
      tool: string
      target: string
      liveAction: PolicyAction
      hypotheticalAction: PolicyAction
      matchedRuleId: string
    }> = []

    for (const tr of input.historicalTraces ?? []) {
      if (!tr.tool) continue
      evaluatedCalls += 1
      let parsedArgs: Record<string, unknown> = {}
      if (tr.args) {
        try {
          const raw = JSON.parse(tr.args) as unknown
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            parsedArgs = raw as Record<string, unknown>
          }
        } catch {
          parsedArgs = {}
        }
      }
      const liveEv = this.evaluateRulesPure(liveRules, tr.tool, parsedArgs)
      const hypoEv = this.evaluateRulesPure(hypotheticalRules, tr.tool, parsedArgs)
      if (liveEv.action !== hypoEv.action) {
        changedCallsCount += 1
        if (hypoEv.action === 'deny') newlyBlockedCount += 1
        else if (hypoEv.action === 'require_approval') newlyRequiringApprovalCount += 1
        else if (hypoEv.action === 'allow') newlyAllowedCount += 1

        if (sampleChanges.length < 15) {
          sampleChanges.push({
            traceId: tr.id,
            ts: tr.ts,
            sessionId: tr.sessionId,
            tool: tr.tool,
            target: redactText(hypoEv.target),
            liveAction: liveEv.action,
            hypotheticalAction: hypoEv.action,
            matchedRuleId: hypoEv.rule.id,
          })
        }
      }
    }

    return {
      simulatedAt: nowIso,
      hypotheticalRulesCount: hypotheticalRules.length,
      scenarioOutcomes,
      historicalBacktest: {
        evaluatedCalls,
        changedCallsCount,
        newlyBlockedCount,
        newlyRequiringApprovalCount,
        newlyAllowedCount,
        sampleChanges,
      },
    }
  }

  private async loadApprovals(): Promise<ApprovalRequestRecord[]> {
    const raw = await readTextFile(this.approvalsFile)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<ApprovalsFile> | null
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.approvals)) return []
      const now = Date.now()
      return parsed.approvals.map((item) => {
        if (item.status === 'pending' && Date.parse(item.expiresAt) <= now) {
          return { ...item, status: 'expired' as const }
        }
        return item
      })
    } catch {
      return []
    }
  }

  private async saveApprovals(approvals: ApprovalRequestRecord[]): Promise<void> {
    const payload: ApprovalsFile = {
      version: 1,
      approvals: approvals.slice(-1000),
    }
    await writeFileAtomic(this.approvalsFile, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async listApprovals(filter?: {
    status?: ApprovalStatus
    sessionId?: string
    runId?: string
  }): Promise<ApprovalRequestRecord[]> {
    await this.init()
    const all = await this.loadApprovals()
    return all
      .filter((item) => {
        if (filter?.status && item.status !== filter.status) return false
        if (filter?.sessionId && item.sessionId !== filter.sessionId) return false
        if (filter?.runId && item.runId !== filter.runId) return false
        return true
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async getApproval(id: string): Promise<ApprovalRequestRecord | null> {
    const all = await this.loadApprovals()
    return all.find((item) => item.id === id) ?? null
  }

  async createApprovalRequest(input: {
    runId?: string | null
    sessionId: string
    agent: string
    tool: string
    args: Record<string, unknown>
    riskLevel: RiskLevel
    reason: string
    ttlMs?: number
  }): Promise<ApprovalRequestRecord> {
    return withLock(this.lockDir, 'approvals', async () => {
      const approvals = await this.loadApprovals()
      const target = extractToolTarget(input.tool, input.args)
      const paramsHash = computeParamsHash(input.tool, target, input.args)
      const now = Date.now()
      // Reuse an identical pending, non-expired approval request in the same session to prevent spam
      const existing = approvals.find(
        (a) =>
          a.sessionId === input.sessionId &&
          a.tool === input.tool &&
          a.paramsHash === paramsHash &&
          a.status === 'pending' &&
          Date.parse(a.expiresAt) > now,
      )
      if (existing) return existing

      const ttl = Math.max(30_000, Math.min(input.ttlMs ?? 15 * 60_000, 24 * 3600_000))
      const summaryRaw = redactText(JSON.stringify(input.args))
      const record: ApprovalRequestRecord = {
        id: `apr_${now.toString(36)}${randomBytes(3).toString('hex')}`,
        runId: input.runId ?? null,
        sessionId: input.sessionId,
        agent: input.agent,
        tool: input.tool,
        target: redactText(target),
        argsSummary: summaryRaw.length > 600 ? `${summaryRaw.slice(0, 600)}…` : summaryRaw,
        paramsHash,
        riskLevel: input.riskLevel,
        reason: input.reason,
        status: 'pending',
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + ttl).toISOString(),
        decidedAt: null,
        decidedBy: null,
        decisionNote: null,
        consumedAt: null,
      }
      approvals.push(record)
      await this.saveApprovals(approvals)
      return record
    })
  }

  /**
   * Verifies if an approved, non-expired, unconsumed grant matches the EXACT
   * tool, session, and canonical parameter hash. Changing any parameter produces
   * a different paramsHash and never inherits an earlier approval.
   */
  async verifyAndConsumeApproval(input: {
    approvalId?: string
    sessionId: string
    tool: string
    args: Record<string, unknown>
  }): Promise<{
    ok: boolean
    record: ApprovalRequestRecord | null
    reason?: string
  }> {
    return withLock(this.lockDir, 'approvals', async () => {
      const approvals = await this.loadApprovals()
      const target = extractToolTarget(input.tool, input.args)
      const paramsHash = computeParamsHash(input.tool, target, input.args)
      const now = Date.now()

      const candidate = approvals.find((a) => {
        if (input.approvalId && a.id !== input.approvalId) return false
        return (
          a.sessionId === input.sessionId &&
          a.tool === input.tool &&
          a.paramsHash === paramsHash &&
          a.status === 'approved' &&
          a.consumedAt === null
        )
      })

      if (!candidate) {
        // Check if approvalId was supplied for different parameters!
        if (input.approvalId) {
          const byId = approvals.find((a) => a.id === input.approvalId)
          if (byId && byId.paramsHash !== paramsHash) {
            return {
              ok: false,
              record: byId,
              reason: 'The call parameters changed after approval (parameter digest mismatch). New approval required.',
            }
          }
          if (byId && Date.parse(byId.expiresAt) <= now) {
            byId.status = 'expired'
            await this.saveApprovals(approvals)
            return {
              ok: false,
              record: byId,
              reason: 'Consent expired before the operation ran.',
            }
          }
        }
        return {
          ok: false,
          record: null,
          reason: 'No valid consent for this operation and parameter set.',
        }
      }

      if (Date.parse(candidate.expiresAt) <= now) {
        candidate.status = 'expired'
        await this.saveApprovals(approvals)
        return {
          ok: false,
          record: candidate,
          reason: 'Consent expired before the operation ran.',
        }
      }

      candidate.consumedAt = new Date(now).toISOString()
      await this.saveApprovals(approvals)
      return { ok: true, record: candidate }
    })
  }

  async decideApproval(
    id: string,
    decision: 'approved' | 'rejected',
    decidedBy: string,
    note?: string,
  ): Promise<ApprovalRequestRecord | null> {
    return withLock(this.lockDir, 'approvals', async () => {
      const approvals = await this.loadApprovals()
      const target = approvals.find((a) => a.id === id)
      if (!target) return null
      if (target.status !== 'pending') {
        throw new Error(`Request ${id} is no longer pending (current state: ${target.status}).`)
      }
      if (Date.parse(target.expiresAt) <= Date.now()) {
        target.status = 'expired'
        await this.saveApprovals(approvals)
        throw new Error(`Request ${id} expired and cannot be approved.`)
      }
      target.status = decision
      target.decidedAt = new Date().toISOString()
      target.decidedBy = decidedBy.trim() || 'operator'
      target.decisionNote = note?.trim() || null
      await this.saveApprovals(approvals)
      return target
    })
  }
}
