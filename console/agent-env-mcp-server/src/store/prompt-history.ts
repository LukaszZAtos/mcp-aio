/**
 * R225: short prompt history for context selection.
 *
 * The store keeps only a whitelisted, redacted entry per prompt-bearing tool
 * call: a hash of the redacted text, at most 200 characters of the prompt, the
 * profile, the tool, token counts, outcome and duration. Full prompt text is
 * never written. The file is append-only JSONL with a byte limit and is
 * disabled with AGENT_ENV_PROMPT_HISTORY=0.
 */
import { createHash, randomBytes } from 'node:crypto'
import { dirname } from 'node:path'

import { appendJsonlLine, journalMaxBytes, type JournalLimit } from '../lib/append-log.js'
import { FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir } from '../lib/fsx.js'
import { redactText } from '../lib/redact.js'

export type PromptHistoryOutcome = 'success' | 'partial' | 'failed' | 'unknown'

export interface PromptHistoryEntry {
  version: 1
  id: string
  ts: string
  contentHash: string
  snippet: string
  profile: string
  tool: string
  toolsUsed: string[]
  inputTokens: number
  outputTokens: number
  durationMs: number
  outcome: PromptHistoryOutcome
  source: 'tool_call' | 'context_optimizer'
  sessionId?: string
  agent?: string
  /** R592: optional project scope used by context pack filters. */
  projectId?: string
}

export interface PromptHistoryInput {
  prompt: string
  profile: string
  tool: string
  toolsUsed?: string[]
  inputTokens: number
  outputTokens: number
  durationMs: number
  outcome: PromptHistoryOutcome
  source?: 'tool_call' | 'context_optimizer'
  sessionId?: string | null
  agent?: string | null
  projectId?: string | null
  extraSecrets?: string[]
}

export const PROMPT_HISTORY_LIMIT: JournalLimit = {
  envName: 'AGENT_ENV_PROMPT_HISTORY_MAX_BYTES',
  defaultBytes: 4 * 1024 * 1024,
}

export const PROMPT_SNIPPET_CHARS = 200

const OUTCOMES: PromptHistoryOutcome[] = ['success', 'partial', 'failed', 'unknown']
const PROMPT_KEYS = [
  'prompt',
  'taskPrompt',
  'query',
  'intent',
  'message',
  'goal',
  'task',
  'focusTopic',
  'symptom',
] as const

function cleanText(value: unknown, extraSecrets: string[], max: number): string {
  if (typeof value !== 'string') return ''
  return redactText(value, extraSecrets).replace(/\s+/g, ' ').trim().slice(0, max)
}

function cleanStringList(value: unknown, extraSecrets: string[], limit: number): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const entry of value) {
    const clean = cleanText(entry, extraSecrets, 80)
    if (clean && !out.includes(clean)) out.push(clean)
    if (out.length >= limit) break
  }
  return out
}

function cleanTokens(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
}

function cleanOutcome(value: unknown): PromptHistoryOutcome {
  return OUTCOMES.includes(value as PromptHistoryOutcome) ? (value as PromptHistoryOutcome) : 'unknown'
}

/** Pick the first prompt-like top-level string argument from tool arguments. */
export function extractPromptFromArgs(rawArgs: unknown): string | null {
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) return null
  const record = rawArgs as Record<string, unknown>
  for (const key of PROMPT_KEYS) {
    const value = record[key]
    if (typeof value === 'string' && value.trim().length >= 2) return value.trim()
  }
  return null
}

function normalizeEntry(parsed: unknown): PromptHistoryEntry | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>
  if (typeof obj.id !== 'string' || typeof obj.ts !== 'string' || typeof obj.contentHash !== 'string') return null
  if (typeof obj.snippet !== 'string' || typeof obj.profile !== 'string' || typeof obj.tool !== 'string') return null
  const source: PromptHistoryEntry['source'] = obj.source === 'context_optimizer' ? 'context_optimizer' : 'tool_call'
  const entry: PromptHistoryEntry = {
    version: 1,
    id: obj.id.slice(0, 80),
    ts: obj.ts.slice(0, 40),
    contentHash: obj.contentHash.slice(0, 64),
    snippet: obj.snippet.slice(0, PROMPT_SNIPPET_CHARS),
    profile: obj.profile.slice(0, 40),
    tool: obj.tool.slice(0, 80),
    toolsUsed: cleanStringList(obj.toolsUsed, [], 8),
    inputTokens: cleanTokens(obj.inputTokens),
    outputTokens: cleanTokens(obj.outputTokens),
    durationMs: cleanTokens(obj.durationMs),
    outcome: cleanOutcome(obj.outcome),
    source,
  }
  if (typeof obj.sessionId === 'string' && obj.sessionId) entry.sessionId = obj.sessionId.slice(0, 120)
  if (typeof obj.agent === 'string' && obj.agent) entry.agent = obj.agent.slice(0, 120)
  if (typeof obj.projectId === 'string' && obj.projectId) entry.projectId = obj.projectId.slice(0, 64)
  return entry
}

export class PromptHistoryStore {
  readonly filePath: string
  readonly enabled: boolean
  readonly maxBytes: number

  constructor(
    filePath: string,
    options?: { enabled?: boolean; maxBytes?: number },
  ) {
    this.filePath = filePath
    this.enabled = options?.enabled !== false
    this.maxBytes = journalMaxBytes(PROMPT_HISTORY_LIMIT, options?.maxBytes)
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  async record(input: PromptHistoryInput): Promise<PromptHistoryEntry | null> {
    if (!this.enabled) return null
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
    if (!prompt) return null
    const extraSecrets = input.extraSecrets ?? []
    const safePrompt = redactText(prompt, extraSecrets).replace(/\s+/g, ' ').trim()
    if (!safePrompt) return null
    const snippet = safePrompt.slice(0, PROMPT_SNIPPET_CHARS)
    const entry: PromptHistoryEntry = {
      version: 1,
      id: `ph_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`,
      ts: new Date().toISOString(),
      contentHash: createHash('sha256').update(snippet, 'utf8').digest('hex'),
      snippet,
      profile: cleanText(input.profile, extraSecrets, 40) || 'unknown',
      tool: cleanText(input.tool, extraSecrets, 80) || 'unknown',
      toolsUsed: cleanStringList(input.toolsUsed ?? [input.tool], extraSecrets, 8),
      inputTokens: cleanTokens(input.inputTokens),
      outputTokens: cleanTokens(input.outputTokens),
      durationMs: cleanTokens(input.durationMs),
      outcome: cleanOutcome(input.outcome),
      source: input.source ?? 'tool_call',
    }
    const sessionId = input.sessionId ? cleanText(input.sessionId, extraSecrets, 120) : ''
    const agent = input.agent ? cleanText(input.agent, extraSecrets, 120) : ''
    const projectId = input.projectId ? cleanText(input.projectId, extraSecrets, 64) : ''
    if (sessionId) entry.sessionId = sessionId
    if (agent) entry.agent = agent
    if (projectId) entry.projectId = projectId
    await appendJsonlLine(this.filePath, JSON.stringify(entry), {
      lockName: 'prompt-history',
      envName: PROMPT_HISTORY_LIMIT.envName,
      defaultBytes: PROMPT_HISTORY_LIMIT.defaultBytes,
      maxBytes: this.maxBytes,
    })
    return entry
  }

  async list(options?: {
    limit?: number
    /** R261: filter every stored entry before the newest-first limit is applied. */
    match?: (entry: PromptHistoryEntry) => boolean
    /** R261: return every stored entry (newest first) without the 500-entry response cap. */
    scanAll?: boolean
  }): Promise<{ entries: PromptHistoryEntry[]; skippedLines: number }> {
    if (!this.enabled) return { entries: [], skippedLines: 0 }
    let raw = ''
    try {
      raw = (await readTextFileCapped(this.filePath, this.maxBytes, PROMPT_HISTORY_LIMIT.envName)) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return { entries: [], skippedLines: 0 }
    }
    const entries: PromptHistoryEntry[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = normalizeEntry(JSON.parse(trimmed))
        if (!parsed) {
          skippedLines += 1
          continue
        }
        entries.push(parsed)
      } catch {
        skippedLines += 1
      }
    }
    const matched = options?.match ? entries.filter(options.match) : entries
    matched.reverse()
    if (options?.scanAll) return { entries: matched, skippedLines }
    const limit = Math.max(1, Math.min(options?.limit ?? 100, 500))
    return { entries: matched.slice(0, limit), skippedLines }
  }

  /** Record a prompt carried by a tool call. Never throws into the call path. */
  async recordFromToolCall(input: {
    rawArgs: unknown
    profile: string
    tool: string
    inputTokens: number
    outputTokens: number
    durationMs: number
    outcome: PromptHistoryOutcome
    sessionId?: string | null
    agent?: string | null
    projectId?: string | null
    extraSecrets?: string[]
  }): Promise<PromptHistoryEntry | null> {
    if (!this.enabled) return null
    const prompt = extractPromptFromArgs(input.rawArgs)
    if (!prompt) return null
    const rawArgsObj = input.rawArgs && typeof input.rawArgs === 'object' && !Array.isArray(input.rawArgs)
      ? (input.rawArgs as Record<string, unknown>)
      : null
    const rawProject = rawArgsObj?.projectId ?? rawArgsObj?.project
    const projectId = typeof rawProject === 'string' && rawProject.trim() ? rawProject.trim().slice(0, 64) : input.projectId
    return this.record({
      prompt,
      profile: input.profile,
      tool: input.tool,
      toolsUsed: [input.tool],
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      durationMs: input.durationMs,
      outcome: input.outcome,
      source: 'tool_call',
      sessionId: input.sessionId,
      agent: input.agent,
      projectId,
      extraSecrets: input.extraSecrets,
    }).catch(() => null)
  }
}
