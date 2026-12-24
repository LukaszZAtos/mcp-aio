import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'
import { unsafeRegexPatternReason } from './regex-safety.js'

export type ToolHookPhase = 'pre_tool_call' | 'post_tool_call'
export type ToolHookAction = 'observe' | 'block'

export interface ToolHookCondition {
  tool?: string
  group?: string
  argPattern?: string
}

export interface ToolHookRule {
  id: string
  name: string
  phase: ToolHookPhase
  enabled: boolean
  when: ToolHookCondition
  action: ToolHookAction
  reason: string
  createdAt: string
  updatedAt: string
}

export interface ToolHookEvalContext {
  phase: ToolHookPhase
  tool: string
  group?: string
  args?: unknown
  resultStatus?: 'ok' | 'error'
}

export interface ToolHookEvalResult {
  decision: 'allow' | 'block'
  phase: ToolHookPhase
  tool: string
  blockedBy: { id: string; name: string; reason: string } | null
  matchedRules: Array<{ id: string; name: string; action: ToolHookAction; reason: string }>
  ruleErrors: Array<{ id: string; error: string }>
  receiptSha256: string
  evaluatedAt: string
}

interface HooksFileShape {
  version: 1
  rules: ToolHookRule[]
}

const MAX_RULES = 100
const MAX_ARG_PATTERN_CHARS = 120
const MAX_ARGS_SERIALIZED_CHARS = 8192

function matchWildcard(pattern: string | undefined, value: string | undefined): boolean {
  const clean = pattern?.trim()
  if (!clean || clean === '*') return true
  if (!value) return false
  const target = value.toLowerCase()
  const pat = clean.toLowerCase()
  if (pat.endsWith('*')) {
    return target.startsWith(pat.slice(0, -1))
  }
  return target === pat
}

function serializeArgsSafe(args: unknown): string {
  try {
    return JSON.stringify(args ?? {}).slice(0, MAX_ARGS_SERIALIZED_CHARS)
  } catch {
    return ''
  }
}

function computeDecisionReceipt(parts: {
  phase: ToolHookPhase
  tool: string
  group: string | null
  decision: 'allow' | 'block'
  blockedById: string | null
  matchedIds: string[]
}): string {
  return createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex')
}

export function evaluateToolHooks(
  rules: ToolHookRule[],
  ctx: ToolHookEvalContext,
): ToolHookEvalResult {
  const matchedRules: ToolHookEvalResult['matchedRules'] = []
  const ruleErrors: ToolHookEvalResult['ruleErrors'] = []
  let blockedBy: ToolHookEvalResult['blockedBy'] = null
  let argsSerialized: string | null = null

  for (const rule of rules) {
    if (!rule.enabled || rule.phase !== ctx.phase) continue
    if (!matchWildcard(rule.when.tool, ctx.tool)) continue
    if (!matchWildcard(rule.when.group, ctx.group)) continue

    if (rule.when.argPattern && rule.when.argPattern.trim().length > 0) {
      const pattern = rule.when.argPattern.trim()
      if (pattern.length > MAX_ARG_PATTERN_CHARS) {
        ruleErrors.push({ id: rule.id, error: `argPattern exceeds ${MAX_ARG_PATTERN_CHARS} chars (fail-open).` })
        continue
      }
      const unsafe = unsafeRegexPatternReason(pattern)
      if (unsafe) {
        ruleErrors.push({ id: rule.id, error: `Unsafe argPattern regular expression (${unsafe}; fail-open).` })
        continue
      }
      let regex: RegExp
      try {
        regex = new RegExp(pattern, 'i')
      } catch {
        ruleErrors.push({ id: rule.id, error: 'Invalid argPattern regular expression (fail-open).' })
        continue
      }
      if (argsSerialized === null) argsSerialized = serializeArgsSafe(ctx.args)
      if (!regex.test(argsSerialized)) continue
    }

    matchedRules.push({
      id: rule.id,
      name: rule.name,
      action: rule.action,
      reason: rule.reason,
    })

    // Only pre_tool_call rules can block; post_tool_call is observe-only.
    if (ctx.phase === 'pre_tool_call' && rule.action === 'block' && !blockedBy) {
      blockedBy = {
        id: rule.id,
        name: rule.name,
        reason: rule.reason,
      }
    }
  }

  const decision: 'allow' | 'block' = blockedBy ? 'block' : 'allow'
  const receiptSha256 = computeDecisionReceipt({
    phase: ctx.phase,
    tool: ctx.tool,
    group: ctx.group ?? null,
    decision,
    blockedById: blockedBy?.id ?? null,
    matchedIds: matchedRules.map((r) => r.id),
  })

  return {
    decision,
    phase: ctx.phase,
    tool: ctx.tool,
    blockedBy,
    matchedRules,
    ruleErrors,
    receiptSha256,
    evaluatedAt: new Date().toISOString(),
  }
}

export class ToolHookStore {
  private readonly filePath: string
  private readonly locksDir: string

  constructor(private readonly homeDir: string) {
    this.filePath = join(homeDir, 'hooks.json')
    this.locksDir = join(homeDir, '.locks')
  }

  private async loadUnlocked(): Promise<ToolHookRule[]> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<HooksFileShape>
      return Array.isArray(parsed.rules) ? parsed.rules : []
    } catch {
      return []
    }
  }

  private async saveUnlocked(rules: ToolHookRule[]): Promise<void> {
    await ensureDir(this.homeDir)
    const payload: HooksFileShape = { version: 1, rules }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(): Promise<ToolHookRule[]> {
    return this.loadUnlocked()
  }

  async upsert(input: {
    id?: string
    name: string
    phase: ToolHookPhase
    enabled?: boolean
    when: ToolHookCondition
    action: ToolHookAction
    reason: string
  }): Promise<ToolHookRule> {
    return withLock(this.locksDir, 'hooks', async () => {
      const rules = await this.loadUnlocked()
      const now = new Date().toISOString()
      const id = input.id?.trim() || `hook_${randomUUID().replace(/-/g, '').slice(0, 12)}`
      const existingIdx = rules.findIndex((r) => r.id === id)
      const record: ToolHookRule = {
        id,
        name: input.name.trim().slice(0, 120),
        phase: input.phase,
        enabled: input.enabled ?? true,
        when: {
          ...(input.when.tool ? { tool: input.when.tool.trim().slice(0, 80) } : {}),
          ...(input.when.group ? { group: input.when.group.trim().slice(0, 60) } : {}),
          ...(input.when.argPattern ? { argPattern: input.when.argPattern.slice(0, MAX_ARG_PATTERN_CHARS) } : {}),
        },
        action: input.action,
        reason: input.reason.trim().slice(0, 240),
        createdAt: existingIdx >= 0 ? rules[existingIdx]!.createdAt : now,
        updatedAt: now,
      }
      if (existingIdx >= 0) {
        rules[existingIdx] = record
      } else {
        if (rules.length >= MAX_RULES) {
          throw new Error(`Maximum ${MAX_RULES} hook rules reached.`)
        }
        rules.push(record)
      }
      await this.saveUnlocked(rules)
      return record
    })
  }

  async remove(id: string): Promise<boolean> {
    return withLock(this.locksDir, 'hooks', async () => {
      const rules = await this.loadUnlocked()
      const next = rules.filter((r) => r.id !== id)
      if (next.length === rules.length) return false
      await this.saveUnlocked(next)
      return true
    })
  }

  async evaluate(ctx: ToolHookEvalContext): Promise<ToolHookEvalResult> {
    const rules = await this.loadUnlocked()
    return evaluateToolHooks(rules, ctx)
  }
}
