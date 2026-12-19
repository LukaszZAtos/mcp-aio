/**
 * The five assistance calls, as functions the MCP tools and the dashboard both
 * call. Neither surface has its own copy of the logic: `tools/assist.ts` parses
 * arguments and this module runs them, and `ui/server.ts` hands a request body
 * to the same functions.
 *
 * Everything works with no provider: the local mode reads text, patterns and
 * git; a provider and a model are used only when both are named.
 */
import { readFile, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'

import type { Config } from '../config.js'
import type { SecretStore } from '../store/secrets.js'
import { PathError, resolveInsideReal, walk } from '../lib/fsx.js'
import { OperationCancelled } from '../lib/request.js'
import { capText, describeError } from '../lib/result.js'
import * as gitToolkit from '../tools/git.js'
import {
  CHANGELOG_SYSTEM,
  EXPLAIN_SYSTEM,
  REVIEW_SYSTEM,
  changelogPrompt,
  commitMessageLocally,
  commitPrompt,
  commitSystem,
  cut,
  explainPrompt,
  keywordsOf,
  parseExplanation,
  parseNumstat,
  parseReview,
  pointsOf,
  reviewDiffLocally,
  reviewPrompt,
  summarizeLocally,
  summaryPrompt,
  summarySystem,
  type DiffFile,
} from './assist.js'
import {
  groupCommits,
  parseCommits,
  renderChangelog,
  summarizeGrouped,
  type ChangelogRange,
} from './changelog.js'
import { causesFrom, extractErrorSignal, type FrameRef } from './diagnose.js'
import { PROVIDER_IDS, chat, providerViews, type ChatOutput, type ProviderId } from './providers.js'

export interface AssistDeps {
  config: Config
  secrets: SecretStore
}

export type AssistOutcome =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; message: string; hint?: string }

export const ASSIST_TOOL_NAMES = ['ai_summarize', 'diff_review', 'commit_message', 'explain_error', 'changelog_draft'] as const
export type AssistToolName = (typeof ASSIST_TOOL_NAMES)[number]

export interface AssistToolInfo {
  name: AssistToolName
  title: string
  summary: string
  /** Body fields this tool reads, so a client renders the right inputs. */
  fields: string[]
  /** True when the call reads the repository instead of a pasted text. */
  git: boolean
  local: string
  model_mode: string
}

export const ASSIST_TOOLS: AssistToolInfo[] = [
  {
    name: 'ai_summarize',
    title: 'Summarize a text',
    summary: 'Condense a log, a file or a page into a few points.',
    fields: ['text', 'path', 'max_points', 'provider', 'model'],
    git: false,
    local: 'Selects the highest-scoring sentences in their original order; nothing is rewritten.',
    model_mode: 'Sends the text and returns a written summary with its token usage.',
  },
  {
    name: 'diff_review',
    title: 'Review the diff',
    summary: 'Report debug output, merge markers, secrets, skipped tests and TODOs in the change.',
    fields: ['cwd', 'path', 'staged', 'max_findings', 'provider', 'model'],
    git: true,
    local: 'Pattern checks over the added lines, each with file, line and severity.',
    model_mode: 'Asks the model for JSON findings over the whole diff.',
  },
  {
    name: 'commit_message',
    title: 'Write a commit message',
    summary: 'Propose a conventional subject and body for the change.',
    fields: ['cwd', 'path', 'staged', 'max_length', 'provider', 'model'],
    git: true,
    local: 'A type from the changed paths, a subject naming the files, a body with line counts.',
    model_mode: 'The model writes the subject and body from the diff.',
  },
  {
    name: 'explain_error',
    title: 'Explain a failure',
    summary: 'Pull the failure out of a stack trace or build log and say what to check.',
    fields: ['text', 'path', 'cwd', 'max_frames', 'provider', 'model'],
    git: false,
    local: 'Extracts the error, the frames that resolve inside the workspace, the command, the exit code and ranked candidate causes.',
    model_mode: 'Sends the extracted signal for a plain-language explanation and a next step.',
  },
  {
    name: 'changelog_draft',
    title: 'Draft release notes',
    summary: 'Group the commits of a range into release notes, breaking changes first.',
    fields: ['cwd', 'from', 'to', 'path', 'limit', 'provider', 'model'],
    git: true,
    local: 'Parses the conventional subjects git printed and groups them; no model, no writes.',
    model_mode: 'The model rewords the grouped commits; every entry still comes from git.',
  },
]

type Mode = { kind: 'local' } | { kind: 'model'; provider: ProviderId; model: string } | { kind: 'error'; message: string; hint?: string }

function chooseMode(config: Config, provider: ProviderId | undefined, model: string | undefined): Mode {
  if (!provider && !model) return { kind: 'local' }
  if (provider && !model) {
    return {
      kind: 'error',
      message: 'Name the model: a provider was given but no model id.',
      hint: 'ai_models lists what a provider offers. Omit both provider and model for the local mode, which needs no key.',
    }
  }
  const fallback = PROVIDER_IDS.includes(config.aiDefaultProvider as ProviderId)
    ? (config.aiDefaultProvider as ProviderId)
    : undefined
  const chosen = provider ?? fallback
  if (!chosen) {
    return {
      kind: 'error',
      message: 'A model was given but no provider, and AGENT_ENV_AI_PROVIDER is not set.',
      hint: 'Pass provider, or set AGENT_ENV_AI_PROVIDER to a default. ai_providers shows which are configured.',
    }
  }
  return { kind: 'model', provider: chosen, model: model as string }
}

async function ask(
  deps: AssistDeps,
  target: { provider: ProviderId; model: string },
  system: string,
  prompt: string,
  baseUrl?: string,
): Promise<ChatOutput> {
  return chat(
    {
      provider: target.provider,
      model: target.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      maxTokens: deps.config.aiMaxTokens,
      baseUrl,
    },
    deps.config,
    deps.secrets,
  )
}

function failure(error: unknown): AssistOutcome {
  if (error instanceof OperationCancelled) {
    return {
      ok: true,
      value: {
        cancelled: true,
        hint: 'The call was cancelled and the connection closed. The provider may still count tokens for a request it received; nothing local was written.',
      },
    }
  }
  const hint = 'Call again without provider and model for the local mode, which needs no key and no network.'
  return { ok: false, message: describeError(error), hint }
}

interface ReadMaterial {
  text: string
  source: { kind: 'text' | 'file'; path?: string }
  truncated: boolean
  originalChars: number
}

type ReadOutcome = { ok: true; read: ReadMaterial } | { ok: false; message: string; hint?: string }

async function readInput(
  deps: AssistDeps,
  text: string | undefined,
  path: string | undefined,
  maxChars: number,
): Promise<ReadOutcome> {
  if (text && path) {
    return { ok: false, message: 'Pass text or path, not both.', hint: 'Choose the material: a string in the call, or a file inside the workspace.' }
  }
  if (!text && !path) return { ok: false, message: 'Pass text (a string) or path (a workspace file).' }

  let raw = text ?? ''
  if (path) {
    try {
      const target = await resolveInsideReal(deps.config.workspaceDir, path)
      const info = await stat(target)
      if (!info.isFile()) return { ok: false, message: `"${path}" is not a file in the workspace.` }
      raw = await readFile(target, 'utf8')
    } catch (error) {
      if (error instanceof PathError) return { ok: false, message: error.message }
      return { ok: false, message: describeError(error), hint: `The workspace root is ${deps.config.workspaceDir}.` }
    }
  }
  if (raw.trim().length === 0) return { ok: false, message: 'The text is empty, so there is nothing to read.' }
  const capped = raw.slice(0, maxChars)
  return {
    ok: true,
    read: {
      text: capped,
      source: path ? { kind: 'file', path } : { kind: 'text' },
      truncated: capped.length < raw.length,
      originalChars: raw.length,
    },
  }
}

export interface SummarizeInput {
  text?: string
  path?: string
  maxPoints: number
  maxChars: number
  provider?: ProviderId
  model?: string
  baseUrl?: string
}

export async function runSummarize(deps: AssistDeps, input: SummarizeInput): Promise<AssistOutcome> {
  const mode = chooseMode(deps.config, input.provider, input.model)
  if (mode.kind === 'error') return { ok: false, message: mode.message, ...(mode.hint ? { hint: mode.hint } : {}) }
  const read = await readInput(deps, input.text, input.path, input.maxChars)
  if (!read.ok) return { ok: false, message: read.message, ...(read.hint ? { hint: read.hint } : {}) }
  const material = read.read

  try {
    if (mode.kind === 'local') {
      const local = summarizeLocally(material.text, input.maxPoints)
      return {
        ok: true,
        value: {
          mode: 'local',
          source: material.source,
          stats: { ...local.stats, truncated: material.truncated, original_chars: material.originalChars },
          summary: local.summary,
          points: local.points,
          keywords: local.keywords,
          hint:
            local.points.length === 0
              ? 'The text is shorter than a sentence: nothing was selected, so summary repeats it.'
              : `Local extractive summary: ${local.points.length} sentence(s) selected from ${local.stats.sentences}. Pass provider and model for a written summary, which can also say what the text means rather than only which lines matter.`,
        },
      }
    }
    const result = await ask(deps, mode, summarySystem(input.maxPoints), summaryPrompt(material.text, input.maxPoints), input.baseUrl)
    return {
      ok: true,
      value: {
        mode: 'model',
        source: material.source,
        stats: { ...summarizeLocally(material.text, input.maxPoints).stats, truncated: material.truncated, original_chars: material.originalChars },
        provider: result.provider,
        model: result.model,
        summary: result.text,
        points: pointsOf(result.text),
        keywords: keywordsOf(material.text),
        usage: result.usage,
        latency_ms: result.latencyMs,
        hint:
          result.text.length === 0
            ? 'The provider returned no text; check finish_reason (a safety stop or a token ceiling can do that).'
            : undefined,
      },
    }
  } catch (error) {
    return failure(error)
  }
}

interface DiffContext {
  root: string
  diff: string
  truncated: boolean
  originalChars: number
  files: DiffFile[]
}

async function readDiff(
  deps: AssistDeps,
  input: { cwd: string; path?: string; staged: boolean; maxChars: number },
): Promise<DiffContext | AssistOutcome> {
  const resolved = await gitToolkit.resolveDir(deps.config, input.cwd)
  if ('error' in resolved) return { ok: false, message: String(resolved.error.content[0]?.text ?? 'Not a folder in the workspace.') }
  const repository = await gitToolkit.requireRepository(resolved.dir)
  if ('error' in repository) return { ok: false, message: String(repository.error.content[0]?.text ?? 'Not a git repository.') }

  const base = ['diff', '--no-color', '--no-ext-diff']
  if (input.staged) base.push('--cached')
  const pathspec = input.path ? ['--', input.path] : []
  const [patch, numstat] = await Promise.all([
    gitToolkit.runGit(resolved.dir, [...base, ...pathspec]),
    gitToolkit.runGit(resolved.dir, ['diff', '--numstat', ...(input.staged ? ['--cached'] : []), ...pathspec]),
  ])
  if (patch.timedOut) return { ok: false, message: 'git diff did not answer within 20 s.' }
  if (patch.code !== 0) return { ok: false, message: 'git diff failed.', hint: patch.stderr.trim() || undefined }
  const capped = capText(patch.stdout, input.maxChars)
  return {
    root: repository.root,
    diff: capped.text,
    truncated: capped.truncated,
    originalChars: capped.originalChars,
    files: parseNumstat(numstat.code === 0 ? numstat.stdout : ''),
  }
}

export interface ReviewInput {
  cwd: string
  path?: string
  staged: boolean
  maxFindings: number
  maxChars: number
  provider?: ProviderId
  model?: string
  baseUrl?: string
}

export async function runReview(deps: AssistDeps, input: ReviewInput): Promise<AssistOutcome> {
  const mode = chooseMode(deps.config, input.provider, input.model)
  if (mode.kind === 'error') return { ok: false, message: mode.message, ...(mode.hint ? { hint: mode.hint } : {}) }
  try {
    const context = await readDiff(deps, { cwd: input.cwd, path: input.path, staged: input.staged, maxChars: input.maxChars })
    if ('ok' in context) return context

    const additions = context.files.reduce((total, file) => total + file.additions, 0)
    const deletions = context.files.reduce((total, file) => total + file.deletions, 0)
    const stats = {
      files: context.files.length,
      additions,
      deletions,
      truncated: context.truncated,
      original_chars: context.originalChars,
    }

    if (mode.kind === 'local') {
      const findings = reviewDiffLocally(context.diff)
      if (additions + deletions > 400) {
        findings.push({
          severity: 'low',
          rule: 'wide-change',
          file: null,
          line: null,
          detail: `${additions + deletions} changed lines across ${context.files.length} file(s); a change this wide is easier to review in parts`,
        })
      }
      const shown = findings.slice(0, input.maxFindings)
      const counts = {
        high: shown.filter((finding) => finding.severity === 'high').length,
        medium: shown.filter((finding) => finding.severity === 'medium').length,
        low: shown.filter((finding) => finding.severity === 'low').length,
      }
      return {
        ok: true,
        value: {
          mode: 'local',
          root: context.root,
          stats,
          findings: shown,
          counts,
          summary:
            shown.length === 0
              ? `No findings in ${context.files.length} changed file(s): no debug output, merge markers, secret-looking assignment, skipped test or TODO in the added lines.`
              : `${shown.length} finding(s) in ${context.files.length} changed file(s): ${counts.high} high, ${counts.medium} medium, ${counts.low} low.`,
          hint:
            context.diff.trim().length === 0
              ? 'The diff is empty for this scope: pass staged: true for the index, or read git_status first.'
              : 'Local review: pattern checks over the added lines, not judgement about the change. Pass provider and model for a review of the diff itself, and run the tests either way.',
        },
      }
    }

    const result = await ask(deps, mode, REVIEW_SYSTEM, reviewPrompt(context.diff), input.baseUrl)
    const parsed = parseReview(result.text)
    const shown = (parsed?.findings ?? []).slice(0, input.maxFindings)
    const counts = {
      high: shown.filter((finding) => finding.severity === 'high').length,
      medium: shown.filter((finding) => finding.severity === 'medium').length,
      low: shown.filter((finding) => finding.severity === 'low').length,
    }
    return {
      ok: true,
      value: {
        mode: 'model',
        root: context.root,
        stats,
        findings: shown,
        counts,
        parsed: parsed !== null,
        summary: parsed?.summary || result.text.slice(0, 500),
        review: parsed ? undefined : result.text,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        latency_ms: result.latencyMs,
        hint: parsed
          ? 'A model reviewed the diff: check each finding against the code, and run the tests.'
          : 'The reply was not the JSON the prompt asked for, so it is returned as review text and findings is empty. Retry, or use the local review.',
      },
    }
  } catch (error) {
    return failure(error)
  }
}

export interface CommitInput {
  cwd: string
  path?: string
  staged: boolean
  maxLength: number
  provider?: ProviderId
  model?: string
  baseUrl?: string
}

export async function runCommitMessage(deps: AssistDeps, input: CommitInput): Promise<AssistOutcome> {
  const mode = chooseMode(deps.config, input.provider, input.model)
  if (mode.kind === 'error') return { ok: false, message: mode.message, ...(mode.hint ? { hint: mode.hint } : {}) }
  try {
    const context = await readDiff(deps, { cwd: input.cwd, path: input.path, staged: input.staged, maxChars: 20_000 })
    if ('ok' in context) return context
    if (context.diff.trim().length === 0 || context.files.length === 0) {
      return {
        ok: false,
        message: `Nothing changed for this scope, so there is no message to write${input.staged ? ' in the index' : ''}.`,
        hint: input.staged
          ? 'Stage the change with sandbox_exec ("git add -A") or drop staged: true to describe the working tree.'
          : 'Make a change first, or stage what you want to describe and pass staged: true.',
      }
    }

    const additions = context.files.reduce((total, file) => total + file.additions, 0)
    const deletions = context.files.reduce((total, file) => total + file.deletions, 0)
    const stats = {
      files: context.files.length,
      additions,
      deletions,
      truncated: context.truncated,
      original_chars: context.originalChars,
    }

    if (mode.kind === 'local') {
      const local = commitMessageLocally(context.files, input.maxLength)
      return {
        ok: true,
        value: {
          mode: 'local',
          root: context.root,
          type: local.type,
          subject: local.subject,
          body: local.body,
          files: context.files,
          stats,
          hint: 'Derived from the changed paths and line counts, without a model: it knows what changed, not why. Edit it before committing, or pass provider and model for a subject written from the diff.',
        },
      }
    }

    const result = await ask(deps, mode, commitSystem(input.maxLength), commitPrompt(context.diff, context.files), input.baseUrl)
    const cleaned = result.text.replace(/^\s*```[a-z]*\s*/i, '').replace(/\s*```\s*$/, '').trim()
    const [firstLine = '', ...rest] = cleaned.split(/\r?\n/)
    const subject = cut(
      firstLine.replace(/^([-*•]|\d+[.)])\s+/, '').replace(/^["'`]|["'`]$/g, '').trim(),
      input.maxLength,
    )
    const type = /^([a-z]+)(\(|:)/.exec(subject)?.[1] ?? commitMessageLocally(context.files, input.maxLength).type
    return {
      ok: true,
      value: {
        mode: 'model',
        root: context.root,
        type,
        subject,
        body: rest.join('\n').replace(/^\s*\n/, '').trim(),
        files: context.files,
        stats,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        latency_ms: result.latencyMs,
        hint:
          subject.length === 0
            ? 'The provider returned no subject line; retry, or use the local mode.'
            : 'A model wrote this from the diff: check that the subject describes the change you meant.',
      },
    }
  } catch (error) {
    return failure(error)
  }
}

// ---------------------------------------------------------------------------
// explain_error

interface ResolvedFrame {
  raw: string
  file: string | null
  line: number | null
  column: number | null
  exists: boolean
  in_workspace: boolean
  in_repo: boolean
  internal: boolean
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel.length > 0 && !rel.startsWith('..') && !isAbsolute(rel)
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

async function resolveFrame(
  frame: FrameRef,
  base: { root: string; workspace: string; cwd: string },
): Promise<ResolvedFrame> {
  const candidatePath = frame.file ?? ''
  const internal = /^node:|^internal[/\\]|[/\\]node_modules[/\\]/.test(candidatePath)
  const candidates: string[] = []
  if (candidatePath) {
    if (isAbsolute(candidatePath)) {
      candidates.push(candidatePath)
    } else {
      candidates.push(resolve(base.cwd, candidatePath), resolve(base.root, candidatePath), resolve(base.workspace, candidatePath))
    }
  }
  let found: string | null = null
  for (const candidate of candidates) {
    if (await isFile(candidate)) {
      found = candidate
      break
    }
  }
  let file: string | null = candidatePath || null
  if (found) {
    file = isInside(base.workspace, found)
      ? relative(base.workspace, found)
      : isInside(base.root, found)
        ? relative(base.root, found)
        : found
  } else if (candidatePath && isAbsolute(candidatePath) && isInside(base.workspace, candidatePath)) {
    file = relative(base.workspace, candidatePath)
  }
  return {
    raw: frame.raw,
    file,
    line: frame.line,
    column: frame.column,
    exists: found !== null,
    in_workspace: found !== null && isInside(base.workspace, found),
    in_repo: found !== null && isInside(base.root, found),
    internal,
  }
}

export interface ExplainInput {
  text?: string
  path?: string
  cwd: string
  maxFrames: number
  maxChars: number
  provider?: ProviderId
  model?: string
  baseUrl?: string
}

export async function runExplainError(deps: AssistDeps, input: ExplainInput): Promise<AssistOutcome> {
  const mode = chooseMode(deps.config, input.provider, input.model)
  if (mode.kind === 'error') return { ok: false, message: mode.message, ...(mode.hint ? { hint: mode.hint } : {}) }

  const resolved = await gitToolkit.resolveDir(deps.config, input.cwd)
  if ('error' in resolved) return { ok: false, message: String(resolved.error.content[0]?.text ?? 'Not a folder in the workspace.') }
  const repository = await gitToolkit.requireRepository(resolved.dir)
  const base = {
    root: 'root' in repository ? repository.root : deps.config.workspaceDir,
    workspace: deps.config.workspaceDir,
    cwd: resolved.dir,
  }

  const read = await readInput(deps, input.text, input.path, input.maxChars)
  if (!read.ok) return { ok: false, message: read.message, ...(read.hint ? { hint: read.hint } : {}) }
  const material = read.read

  const extracted = extractErrorSignal(material.text, input.maxFrames)
  const frames = await Promise.all(extracted.frames.map((frame) => resolveFrame(frame, base)))
  const codeFrames = frames.filter((frame) => frame.exists && frame.in_workspace && !frame.internal)
  const causes = causesFrom(material.text, extracted, 5)
  const clean = extracted.error === null && codeFrames.length === 0 && (extracted.exitCode === null || extracted.exitCode === 0)

  const signal = {
    error: extracted.error ? { type: extracted.error.type, message: extracted.error.message } : null,
    errors: extracted.errors,
    command: extracted.command ? { command: extracted.command.command, source: extracted.command.source } : null,
    exit_code: extracted.exitCode,
    frames,
    code_frames: codeFrames.map((frame) => ({ file: frame.file, line: frame.line, column: frame.column })),
  }
  const stats = {
    chars: material.text.length,
    lines: material.text.split(/\r?\n/).length,
    truncated: material.truncated,
    original_chars: material.originalChars,
  }
  const summary = clean
    ? 'No error signal in the text: no error line, no code frame inside the workspace and no non-zero exit code.'
    : [
        extracted.error ? `${extracted.error.type}: ${extracted.error.message}`.slice(0, 200) : 'No error line found',
        `${codeFrames.length} code frame(s)`,
        `${causes.length} candidate cause(s)`,
      ].join(' · ')

  const baseValue = { source: material.source, stats, signal, causes, clean, summary }
  const hint = clean
    ? 'A clean log is a valid answer: there is nothing to explain. If the failure is elsewhere, pass the text that contains it.'
    : 'The error, frames, command and causes are extracted from the text; the frames marked exists: true were resolved on disk, the rest are text from the log. Pass provider and model for a plain-language explanation.'

  try {
    if (mode.kind === 'local') {
      return { ok: true, value: { mode: 'local', ...baseValue, hint } }
    }
    const result = await ask(deps, mode, EXPLAIN_SYSTEM, explainPrompt({ ...signal, causes }), input.baseUrl)
    const parsed = parseExplanation(result.text)
    return {
      ok: true,
      value: {
        mode: 'model',
        ...baseValue,
        explanation: parsed?.explanation || result.text,
        next_step: parsed?.nextStep ?? null,
        parsed: parsed !== null,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        latency_ms: result.latencyMs,
        hint: parsed
          ? 'signal, causes and summary are the local extraction; explanation and next_step came from the model.'
          : 'The reply was not the JSON the prompt asked for, so it is returned as explanation and next_step is null. Retry, or use the local extraction.',
      },
    }
  } catch (error) {
    return failure(error)
  }
}

// ---------------------------------------------------------------------------
// changelog_draft

const LOG_FORMAT = '%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1f%b%x1e'

function rejectedRevision(value: string): boolean {
  return value.startsWith('-') || /\s/.test(value)
}

export interface ChangelogInput {
  cwd: string
  from?: string
  to?: string
  path?: string
  limit: number
  provider?: ProviderId
  model?: string
  baseUrl?: string
}

export async function runChangelog(deps: AssistDeps, input: ChangelogInput): Promise<AssistOutcome> {
  const mode = chooseMode(deps.config, input.provider, input.model)
  if (mode.kind === 'error') return { ok: false, message: mode.message, ...(mode.hint ? { hint: mode.hint } : {}) }
  for (const [key, value] of [['from', input.from], ['to', input.to]] as const) {
    if (value && rejectedRevision(value)) {
      return { ok: false, message: `"${key}" is not a revision: "${value}".`, hint: 'Pass a tag, a branch or a commit hash, without spaces and without a leading dash.' }
    }
  }

  const resolved = await gitToolkit.resolveDir(deps.config, input.cwd)
  if ('error' in resolved) return { ok: false, message: String(resolved.error.content[0]?.text ?? 'Not a folder in the workspace.') }
  const repository = await gitToolkit.requireRepository(resolved.dir)
  if ('error' in repository) return { ok: false, message: String(repository.error.content[0]?.text ?? 'Not a git repository.') }

  const to = input.to ?? 'HEAD'
  let range: ChangelogRange
  if (input.from) {
    range = { from: input.from, to, kind: 'explicit' }
  } else {
    const tag = await gitToolkit.runGit(resolved.dir, ['describe', '--tags', '--abbrev=0', to])
    range = tag.code === 0 && tag.stdout.trim() ? { from: tag.stdout.trim(), to, kind: 'tag' } : { from: null, to, kind: 'recent' }
  }

  const args = ['log', `--format=${LOG_FORMAT}`]
  if (range.kind === 'recent') args.push('-n', String(input.limit))
  else args.push(`${range.from ?? ''}..${range.to}`)
  if (input.path) args.push('--', input.path)

  const log = await gitToolkit.runGit(resolved.dir, args, 30_000)
  if (log.timedOut) return { ok: false, message: 'git log did not answer within 30 s.' }
  if (log.code !== 0) {
    const stderr = log.stderr.trim()
    const unborn = /does not have any commits yet|ambiguous argument 'HEAD'|unknown revision|bad revision/i.test(stderr)
    if (unborn && !input.from) {
      const grouped = groupCommits([])
      return {
        ok: true,
        value: {
          mode: 'local',
          root: repository.root,
          range,
          counts: grouped.counts,
          breaking: [],
          sections: [],
          markdown: renderChangelog(grouped, range),
          summary: summarizeGrouped(grouped),
          stats: { commits: 0, limit: input.limit, truncated: false },
          hint: 'The repository has no commits yet, so there is no history to turn into release notes. Staged files are not commits.',
        },
      }
    }
    return {
      ok: false,
      message: input.from ? `git log failed for the range ${range.from}..${range.to}.` : 'git log failed.',
      hint: stderr || undefined,
    }
  }

  const commits = parseCommits(log.stdout)
  const grouped = groupCommits(commits)
  const stats = { commits: commits.length, limit: input.limit, truncated: range.kind === 'recent' && commits.length >= input.limit }
  const markdown = renderChangelog(grouped, range)
  const baseValue = {
    root: repository.root,
    range,
    counts: grouped.counts,
    breaking: grouped.breaking,
    sections: grouped.sections,
    summary: summarizeGrouped(grouped),
    stats,
  }

  try {
    if (mode.kind === 'local') {
      return {
        ok: true,
        value: {
          mode: 'local',
          ...baseValue,
          markdown,
          hint: 'Grouped from the conventional subjects in git: breaking changes first, then by type. Nothing was written; copy the Markdown into CHANGELOG.md or a release body.',
        },
      }
    }
    const result = await ask(deps, mode, CHANGELOG_SYSTEM, changelogPrompt(grouped, range), input.baseUrl)
    const polished = result.text.replace(/^\s*```(?:markdown|md)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
    return {
      ok: true,
      value: {
        mode: 'model',
        ...baseValue,
        markdown: polished || markdown,
        local_markdown: markdown,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        latency_ms: result.latencyMs,
        hint: polished
          ? 'The commits, grouping and order are from git; the model only reworded the lines. Compare with local_markdown before publishing.'
          : 'The provider returned no text, so the local Markdown is used unchanged.',
      },
    }
  } catch (error) {
    return failure(error)
  }
}

// ---------------------------------------------------------------------------
// The dashboard's one door into the same five functions.

function asString(body: Record<string, unknown>, key: string, max: number): string | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error(`"${key}" must be a string.`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new Error(`"${key}" is longer than ${max} characters.`)
  return trimmed
}

function asNumber(body: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const value = body[key]
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`"${key}" must be a number.`)
  if (value < min || value > max) throw new Error(`"${key}" must be between ${min} and ${max}.`)
  return Math.trunc(value)
}

function asProvider(body: Record<string, unknown>): ProviderId | undefined {
  const value = body.provider
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new Error('"provider" must be a string.')
  if (!PROVIDER_IDS.includes(value as ProviderId)) {
    throw new Error(`"provider" must be one of ${PROVIDER_IDS.join(', ')}.`)
  }
  return value as ProviderId
}

/** Used by the dashboard: one tool name plus a JSON body, same functions. */
export async function runAssistTool(name: string, deps: AssistDeps, body: Record<string, unknown>): Promise<AssistOutcome> {
  if (!(ASSIST_TOOL_NAMES as readonly string[]).includes(name)) {
    return { ok: false, message: `No assist tool "${name}".`, hint: `Known: ${ASSIST_TOOL_NAMES.join(', ')}.` }
  }
  try {
    const provider = asProvider(body)
    const model = asString(body, 'model', 200)
    const baseUrl = asString(body, 'base_url', 2_000)
    const common = { ...(provider ? { provider } : {}), ...(model ? { model } : {}), ...(baseUrl ? { baseUrl } : {}) }

    if (name === 'ai_summarize') {
      return runSummarize(deps, {
        ...common,
        ...(asString(body, 'text', 200_000) ? { text: asString(body, 'text', 200_000)! } : {}),
        ...(asString(body, 'path', 500) ? { path: asString(body, 'path', 500)! } : {}),
        maxPoints: asNumber(body, 'max_points', 5, 1, 20),
        maxChars: asNumber(body, 'max_chars', 20_000, 500, 200_000),
      })
    }
    if (name === 'explain_error') {
      return runExplainError(deps, {
        ...common,
        ...(asString(body, 'text', 200_000) ? { text: asString(body, 'text', 200_000)! } : {}),
        ...(asString(body, 'path', 500) ? { path: asString(body, 'path', 500)! } : {}),
        cwd: asString(body, 'cwd', 500) ?? '.',
        maxFrames: asNumber(body, 'max_frames', 8, 1, 50),
        maxChars: asNumber(body, 'max_chars', 40_000, 500, 200_000),
      })
    }
    if (name === 'diff_review') {
      return runReview(deps, {
        ...common,
        cwd: asString(body, 'cwd', 500) ?? '.',
        ...(asString(body, 'path', 500) ? { path: asString(body, 'path', 500)! } : {}),
        staged: body.staged === true,
        maxFindings: asNumber(body, 'max_findings', 20, 1, 100),
        maxChars: asNumber(body, 'max_chars', 20_000, 2_000, 200_000),
      })
    }
    if (name === 'commit_message') {
      return runCommitMessage(deps, {
        ...common,
        cwd: asString(body, 'cwd', 500) ?? '.',
        ...(asString(body, 'path', 500) ? { path: asString(body, 'path', 500)! } : {}),
        staged: body.staged === true,
        maxLength: asNumber(body, 'max_length', 72, 20, 200),
      })
    }
    return runChangelog(deps, {
      ...common,
      cwd: asString(body, 'cwd', 500) ?? '.',
      ...(asString(body, 'from', 200) ? { from: asString(body, 'from', 200)! } : {}),
      ...(asString(body, 'to', 200) ? { to: asString(body, 'to', 200)! } : {}),
      ...(asString(body, 'path', 500) ? { path: asString(body, 'path', 500)! } : {}),
      limit: asNumber(body, 'limit', 200, 1, 1_000),
    })
  } catch (error) {
    return { ok: false, message: describeError(error) }
  }
}

export interface AssistCatalog {
  tools: AssistToolInfo[]
  default_provider: string | null
  ready_providers: string[]
  model_mode: boolean
  hint: string
}

/** What the dashboard shows before a run: the tools and whether a model can answer. */
export async function assistCatalog(deps: AssistDeps): Promise<AssistCatalog> {
  const views = await providerViews(deps.config, deps.secrets)
  const ready = views.filter((view) => !view.keyRequired || view.keyConfigured).map((view) => view.provider)
  return {
    tools: ASSIST_TOOLS,
    default_provider: deps.config.aiDefaultProvider || null,
    ready_providers: ready,
    model_mode: ready.length > 0,
    hint:
      ready.length > 0
        ? `Local mode needs nothing. A model is ready through ${ready.join(', ')}; pass provider and model, or set AGENT_ENV_AI_PROVIDER.`
        : 'No AI provider is configured, so every tool runs in local mode: the extraction, grouping and heuristics need no key. A provider key would add the model mode.',
  }
}

/** Workspace files for the dashboard's file picker, newest first. */
export async function assistFiles(config: Config): Promise<{ files: string[]; truncated: boolean; root: string }> {
  const entries = await walk(config.workspaceDir, { limit: 400, depth: 4 })
  const files = entries
    .filter((entry) => entry.type === 'file')
    .map((entry) => entry.path)
    .sort()
  // The walk's limit covers files and folders, so the listing is short when it
  // stopped at the limit, not only when the file count reached it.
  return { files, truncated: entries.length >= 400, root: config.workspaceDir }
}
