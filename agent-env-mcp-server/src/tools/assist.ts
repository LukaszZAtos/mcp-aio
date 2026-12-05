/**
 * Assistance: three calls that turn raw material into something an agent can
 * act on — a summary of a long text, a review of a diff, a commit message.
 *
 * Each one runs locally by default: deterministic heuristics with no provider,
 * no key and no network, so it works on a fresh install. Naming a provider and
 * a model sends the same input through `ai/providers.ts` and returns what the
 * model wrote, with its token usage.
 */
import { readFile, stat } from 'node:fs/promises'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import {
  PROVIDER_IDS,
  chat,
  type ChatOutput,
  type ProviderId,
} from '../ai/providers.js'
import {
  REVIEW_SYSTEM,
  commitMessageLocally,
  commitPrompt,
  commitSystem,
  cut,
  keywordsOf,
  parseNumstat,
  parseReview,
  pointsOf,
  reviewDiffLocally,
  reviewPrompt,
  summarizeLocally,
  summaryPrompt,
  summarySystem,
  type DiffFile,
} from '../ai/assist.js'
import { PathError, resolveInside } from '../lib/fsx.js'
import { OperationCancelled } from '../lib/request.js'
import { capText, describeError, fail, okJson, type ToolResult } from '../lib/result.js'
import type { SecretStore } from '../store/secrets.js'
import { requireRepository, resolveDir, runGit } from './git.js'

const providerEnum = z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]])

const WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const

type Mode =
  | { kind: 'local' }
  | { kind: 'model'; provider: ProviderId; model: string }
  | { kind: 'error'; result: ToolResult }

/**
 * No provider and no model means the local mode. Naming only one of the two is
 * a mistake worth failing on: the caller asked for a model and would otherwise
 * silently get a heuristic.
 */
function chooseMode(config: Config, provider: ProviderId | undefined, model: string | undefined): Mode {
  if (!provider && !model) return { kind: 'local' }
  if (provider && !model) {
    return {
      kind: 'error',
      result: fail(
        'Name the model: a provider was given but no model id.',
        'ai_models lists what a provider offers. Omit both provider and model for the local mode, which needs no key.',
      ),
    }
  }
  const fallback = PROVIDER_IDS.includes(config.aiDefaultProvider as ProviderId)
    ? (config.aiDefaultProvider as ProviderId)
    : undefined
  const chosen = provider ?? fallback
  if (!chosen) {
    return {
      kind: 'error',
      result: fail(
        'A model was given but no provider, and AGENT_ENV_AI_PROVIDER is not set.',
        'Pass provider, or set AGENT_ENV_AI_PROVIDER to a default. ai_providers shows which are configured.',
      ),
    }
  }
  return { kind: 'model', provider: chosen, model: model as string }
}

function modelCancelled(what: string): ToolResult {
  return okJson({
    cancelled: true,
    hint: `The call was cancelled and the connection closed. ${what} The provider may already be counting tokens for a request it received; nothing local was written.`,
  })
}

interface DiffContext {
  root: string
  diff: string
  truncated: boolean
  originalChars: number
  files: DiffFile[]
}

/** The patch and its numstat in one read, so both describe the same tree. */
async function readDiff(
  config: Config,
  input: { cwd: string; path?: string; staged: boolean; maxChars: number },
): Promise<DiffContext | { error: ToolResult }> {
  const resolved = await resolveDir(config, input.cwd)
  if ('error' in resolved) return { error: resolved.error }
  const repository = await requireRepository(resolved.dir)
  if ('error' in repository) return { error: repository.error }

  const base = ['diff', '--no-color', '--no-ext-diff']
  if (input.staged) base.push('--cached')
  const pathspec = input.path ? ['--', input.path] : []
  const [patch, numstat] = await Promise.all([
    runGit(resolved.dir, [...base, ...pathspec]),
    runGit(resolved.dir, ['diff', '--numstat', ...(input.staged ? ['--cached'] : []), ...pathspec]),
  ])

  if (patch.timedOut) return { error: fail('git diff did not answer within 20 s.') }
  if (patch.code !== 0) return { error: fail('git diff failed.', patch.stderr.trim() || undefined) }
  const capped = capText(patch.stdout, input.maxChars)
  return {
    root: repository.root,
    diff: capped.text,
    truncated: capped.truncated,
    originalChars: capped.originalChars,
    files: parseNumstat(numstat.code === 0 ? numstat.stdout : ''),
  }
}

async function askModel(
  config: Config,
  secrets: SecretStore,
  mode: { provider: ProviderId; model: string },
  system: string,
  prompt: string,
  baseUrl?: string,
): Promise<ChatOutput> {
  return chat(
    {
      provider: mode.provider,
      model: mode.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      maxTokens: config.aiMaxTokens,
      baseUrl,
    },
    config,
    secrets,
  )
}

export function registerAssistTools(server: McpServer, config: Config, secrets: SecretStore): void {
  server.registerTool(
    'ai_summarize',
    {
      title: 'Condense a text without losing its facts',
      description: `Turn a long text — a log, a file, a web page, a transcript — into a few sentences an agent can read instead of the original.

Args:
  - text (string): the text to summarize, up to 200000 characters. Use text or path, not both.
  - path (string): a file inside the workspace to read and summarize instead.
  - max_points (number): how many points to keep, 1-20. Default 5.
  - max_chars (number): characters of the input that are read, 500-200000. Default 20000; the rest is reported as truncated.
  - provider / model / base_url: optional. Without provider and model the summary is local: the highest-scoring sentences are selected, kept in their original order and joined, so nothing is rewritten and no provider is called. With them the text goes to the model and its written summary comes back.

Returns: JSON {mode: "local" | "model", source: {kind, path?}, stats: {chars, words, sentences, truncated, original_chars}, summary, points: string[], keywords: [{term, count}], provider?, model?, usage?, latency_ms?, hint?}. \`points\` is empty in model mode when the reply was prose rather than bullets; \`summary\` always holds the whole answer.

Errors: neither text nor path, both at once, an empty text, a file outside the workspace or missing, a provider named without a model, a key the provider refuses. A missing key never falls back to another provider.

Cost: local mode is free. Model mode sends the capped text once and returns the tokens the provider reported.`,
      inputSchema: {
        text: z.string().min(1).max(200_000).optional().describe('Text to summarize'),
        path: z.string().min(1).max(500).optional().describe('Workspace file to summarize instead'),
        max_points: z.number().int().min(1).max(20).default(5).describe('Points to keep'),
        max_chars: z.number().int().min(500).max(200_000).default(20_000).describe('Characters of input read'),
        provider: providerEnum.optional(),
        model: z.string().min(1).max(200).optional(),
        base_url: z.string().min(1).max(2_000).optional(),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      if (args.text && args.path) {
        return fail('Pass text or path, not both.', 'Choose the material: a string in the call, or a file inside the workspace.')
      }
      if (!args.text && !args.path) {
        return fail('Pass text (a string) or path (a workspace file) to summarize.')
      }
      const mode = chooseMode(config, args.provider, args.model)
      if (mode.kind === 'error') return mode.result

      let raw = args.text ?? ''
      const source: { kind: 'text' | 'file'; path?: string } = args.path ? { kind: 'file', path: args.path } : { kind: 'text' }
      if (args.path) {
        try {
          const target = resolveInside(config.workspaceDir, args.path)
          const info = await stat(target)
          if (!info.isFile()) return fail(`"${args.path}" is not a file in the workspace.`)
          raw = await readFile(target, 'utf8')
        } catch (error) {
          if (error instanceof PathError) return fail(error.message)
          return fail(describeError(error), `The workspace root is ${config.workspaceDir}.`)
        }
      }
      if (raw.trim().length === 0) return fail('The text is empty, so there is nothing to summarize.')

      const capped = raw.slice(0, args.max_chars)
      const truncated = capped.length < raw.length

      try {
        if (mode.kind === 'local') {
          const local = summarizeLocally(capped, args.max_points)
          return okJson({
            mode: 'local',
            source,
            stats: { ...local.stats, truncated, original_chars: raw.length },
            summary: local.summary,
            points: local.points,
            keywords: local.keywords,
            hint:
              local.points.length === 0
                ? 'The text is shorter than a sentence: nothing was selected, so summary repeats it.'
                : `Local extractive summary: ${local.points.length} sentence(s) selected from ${local.stats.sentences}. Pass provider and model for a written summary, which can also say what the text means rather than only which lines matter.`,
          })
        }

        const result = await askModel(
          config,
          secrets,
          mode,
          summarySystem(args.max_points),
          summaryPrompt(capped, args.max_points),
          args.base_url,
        )
        return okJson({
          mode: 'model',
          source,
          stats: { ...summarizeLocally(capped, args.max_points).stats, truncated, original_chars: raw.length },
          provider: result.provider,
          model: result.model,
          summary: result.text,
          points: pointsOf(result.text),
          keywords: keywordsOf(capped),
          usage: result.usage,
          latency_ms: result.latencyMs,
          hint: result.text.length === 0 ? 'The provider returned no text; check finish_reason (a safety stop or a token ceiling can do that).' : undefined,
        })
      } catch (error) {
        if (error instanceof OperationCancelled) return modelCancelled('The summary was not produced.')
        return fail(
          describeError(error),
          'Call again without provider and model for the local summary, which needs no key and no network.',
        )
      }
    },
  )

  server.registerTool(
    'diff_review',
    {
      title: 'Review the working tree before committing',
      description: `Read the diff of the workspace repository and report what a reviewer should look at: debug output left in, merge markers, a secret-looking assignment, a skipped test, a TODO, an environment file in the change.

Args:
  - cwd (string): folder inside the workspace, default ".". The repository is found upwards from it.
  - path (string): limit the review to this file or folder, relative to cwd.
  - staged (boolean): review the index instead of the working tree, default false.
  - max_findings (number): findings returned, 1-100. Default 20.
  - max_chars (number): characters of the patch that are read, 2000-200000. Default 20000.
  - provider / model / base_url: optional. Without them the review is local: pattern checks over the added lines, each with severity and line number. With them the capped diff goes to the model, which is asked for JSON {summary, findings}; a reply that is not that JSON comes back as review text with parsed: false instead of being dropped.

Returns: JSON {mode, root, stats: {files, additions, deletions, truncated, original_chars}, findings: [{severity, rule, file, line, detail}], counts: {high, medium, low}, summary, provider?, model?, usage?, latency_ms?, parsed?, review?, hint}.

A clean tree is a success with an empty findings list, not an error: there is simply nothing to review. The local rules are patterns, not judgement — they find leftovers, and they cannot tell whether a change is correct. Treat either mode as advice and run the tests.

Errors: no git executable, not a repository, a path outside the workspace, a provider named without a model, a provider that refuses the key.`,
      inputSchema: {
        cwd: z.string().max(500).default('.').describe('Folder inside the workspace'),
        path: z.string().max(500).optional().describe('File or folder, relative to cwd'),
        staged: z.boolean().default(false).describe('Review the index, not the working tree'),
        max_findings: z.number().int().min(1).max(100).default(20).describe('Findings returned'),
        max_chars: z.number().int().min(2_000).max(200_000).default(20_000).describe('Characters of the patch read'),
        provider: providerEnum.optional(),
        model: z.string().min(1).max(200).optional(),
        base_url: z.string().min(1).max(2_000).optional(),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      const mode = chooseMode(config, args.provider, args.model)
      if (mode.kind === 'error') return mode.result

      try {
        const context = await readDiff(config, {
          cwd: args.cwd,
          path: args.path,
          staged: args.staged,
          maxChars: args.max_chars,
        })
        if ('error' in context) return context.error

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
          const shown = findings.slice(0, args.max_findings)
          const counts = {
            high: shown.filter((finding) => finding.severity === 'high').length,
            medium: shown.filter((finding) => finding.severity === 'medium').length,
            low: shown.filter((finding) => finding.severity === 'low').length,
          }
          return okJson({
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
          })
        }

        const result = await askModel(
          config,
          secrets,
          mode,
          REVIEW_SYSTEM,
          reviewPrompt(context.diff),
          args.base_url,
        )
        const parsed = parseReview(result.text)
        const shown = (parsed?.findings ?? []).slice(0, args.max_findings)
        const counts = {
          high: shown.filter((finding) => finding.severity === 'high').length,
          medium: shown.filter((finding) => finding.severity === 'medium').length,
          low: shown.filter((finding) => finding.severity === 'low').length,
        }
        return okJson({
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
        })
      } catch (error) {
        if (error instanceof OperationCancelled) return modelCancelled('The review was not produced.')
        return fail(
          describeError(error),
          'Call again without provider and model for the local review, which needs no key.',
        )
      }
    },
  )

  server.registerTool(
    'commit_message',
    {
      title: 'Write the commit message for what changed',
      description: `Propose a commit message for the working tree or the index, from the diff itself.

Args:
  - cwd (string): folder inside the workspace, default ".".
  - path (string): limit the change to this file or folder.
  - staged (boolean): describe the index instead of the working tree, default false — run git add first with sandbox_exec.
  - max_length (number): the subject ceiling, 20-200. Default 72.
  - provider / model / base_url: optional. Without them the message is local: a conventional-commit type from the changed paths (docs, test, ci, build, refactor, chore, feat), a subject naming the file or the count of files, and a body listing every path with its line counts. With them the diff goes to the model and its subject and body come back.

Returns: JSON {mode, root, type, subject, body, files: [{path, additions, deletions}], stats: {files, additions, deletions, truncated, original_chars}, provider?, model?, usage?, latency_ms?, hint}.

The message is a proposal, never a commit: nothing is staged, committed or pushed, and no file is written. Read the subject before using it — the local mode knows what changed and where, not why.

Errors: nothing changed for this scope (says to pass staged: true or make a change), no git executable, not a repository, a path outside the workspace, a provider named without a model, a provider that refuses the key.`,
      inputSchema: {
        cwd: z.string().max(500).default('.').describe('Folder inside the workspace'),
        path: z.string().max(500).optional().describe('File or folder, relative to cwd'),
        staged: z.boolean().default(false).describe('Describe the index, not the working tree'),
        max_length: z.number().int().min(20).max(200).default(72).describe('Subject length ceiling'),
        provider: providerEnum.optional(),
        model: z.string().min(1).max(200).optional(),
        base_url: z.string().min(1).max(2_000).optional(),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      const mode = chooseMode(config, args.provider, args.model)
      if (mode.kind === 'error') return mode.result

      try {
        const context = await readDiff(config, {
          cwd: args.cwd,
          path: args.path,
          staged: args.staged,
          maxChars: 20_000,
        })
        if ('error' in context) return context.error
        if (context.diff.trim().length === 0 || context.files.length === 0) {
          return fail(
            `Nothing changed for this scope, so there is no message to write${args.staged ? ' in the index' : ''}.`,
            args.staged
              ? 'Stage the change with sandbox_exec ("git add -A") or drop staged: true to describe the working tree.'
              : 'Make a change first, or stage what you want to describe and pass staged: true.',
          )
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
          const local = commitMessageLocally(context.files, args.max_length)
          return okJson({
            mode: 'local',
            root: context.root,
            type: local.type,
            subject: local.subject,
            body: local.body,
            files: context.files,
            stats,
            hint: 'Derived from the changed paths and line counts, without a model: it knows what changed, not why. Edit it before committing, or pass provider and model for a subject written from the diff.',
          })
        }

        const result = await askModel(
          config,
          secrets,
          mode,
          commitSystem(args.max_length),
          commitPrompt(context.diff, context.files),
          args.base_url,
        )
        const cleaned = result.text
          .replace(/^\s*```[a-z]*\s*/i, '')
          .replace(/\s*```\s*$/, '')
          .trim()
        const [firstLine = '', ...rest] = cleaned.split(/\r?\n/)
        const subject = cut(
          firstLine.replace(/^([-*•]|\d+[.)])\s+/, '').replace(/^["'`]|["'`]$/g, '').trim(),
          args.max_length,
        )
        const type = /^([a-z]+)(\(|:)/.exec(subject)?.[1] ?? commitMessageLocally(context.files, args.max_length).type
        return okJson({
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
        })
      } catch (error) {
        if (error instanceof OperationCancelled) return modelCancelled('The commit message was not produced.')
        return fail(
          describeError(error),
          'Call again without provider and model for the local message, which needs no key.',
        )
      }
    },
  )
}
