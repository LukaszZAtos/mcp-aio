/**
 * Assistance tools: five calls that turn raw material into something an agent
 * can act on. Each one runs locally by default and sends the same input to a
 * model only when `provider` and `model` are named.
 *
 * This file is the MCP surface: Zod validation and a description. The work
 * itself lives in `ai/assist-runner.ts`, which the dashboard calls too, so the
 * two surfaces cannot drift apart.
 */
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { PROVIDER_IDS, type ProviderId } from '../ai/providers.js'
import {
  runChangelog,
  runCommitMessage,
  runExplainError,
  runReview,
  runSummarize,
  type AssistOutcome,
} from '../ai/assist-runner.js'
import { fail, okJson, type ToolResult } from '../lib/result.js'
import type { SecretStore } from '../store/secrets.js'

const providerEnum = z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]])

const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const

// Reading a log or a diff writes nothing, and the tools here never touch the
// repository: only a model call reaches outside this machine.
const readOnlyUnlessModel = annotations

function result(outcome: AssistOutcome): ToolResult {
  return outcome.ok ? okJson(outcome.value) : fail(outcome.message, outcome.hint)
}

const modelArgs = {
  provider: providerEnum.optional(),
  model: z.string().min(1).max(200).optional(),
  base_url: z.string().min(1).max(2_000).optional(),
}

export function registerAssistTools(server: McpServer, config: Config, secrets: SecretStore): void {
  const deps = { config, secrets }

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
        ...modelArgs,
      },
      annotations: readOnlyUnlessModel,
    },
    async (args) =>
      result(
        await runSummarize(deps, {
          ...(args.text !== undefined ? { text: args.text } : {}),
          ...(args.path !== undefined ? { path: args.path } : {}),
          maxPoints: args.max_points,
          maxChars: args.max_chars,
          ...(args.provider ? { provider: args.provider } : {}),
          ...(args.model ? { model: args.model } : {}),
          ...(args.base_url ? { baseUrl: args.base_url } : {}),
        }),
      ),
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
        ...modelArgs,
      },
      annotations: readOnlyUnlessModel,
    },
    async (args) =>
      result(
        await runReview(deps, {
          cwd: args.cwd,
          ...(args.path !== undefined ? { path: args.path } : {}),
          staged: args.staged,
          maxFindings: args.max_findings,
          maxChars: args.max_chars,
          ...(args.provider ? { provider: args.provider } : {}),
          ...(args.model ? { model: args.model } : {}),
          ...(args.base_url ? { baseUrl: args.base_url } : {}),
        }),
      ),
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
        ...modelArgs,
      },
      annotations: readOnlyUnlessModel,
    },
    async (args) =>
      result(
        await runCommitMessage(deps, {
          cwd: args.cwd,
          ...(args.path !== undefined ? { path: args.path } : {}),
          staged: args.staged,
          maxLength: args.max_length,
          ...(args.provider ? { provider: args.provider } : {}),
          ...(args.model ? { model: args.model } : {}),
          ...(args.base_url ? { baseUrl: args.base_url } : {}),
        }),
      ),
  )

  server.registerTool(
    'explain_error',
    {
      title: 'Explain a failure from its log',
      description: `Read a stack trace, a build log or a test output and extract the failure: the error type and message, the frames that resolve to real files in this workspace, the command that failed, the exit code, and a ranked list of likely causes.

Args:
  - text (string): the log, up to 200000 characters. Use text or path, not both.
  - path (string): a log file inside the workspace to read instead.
  - cwd (string): folder inside the workspace used to resolve relative frames, default ".". The repository is found upwards from it.
  - max_frames (number): frames kept, 1-50. Default 8.
  - max_chars (number): characters of the log read, 500-200000. Default 40000; the rest is reported as truncated.
  - provider / model / base_url: optional. Without them the answer is the extracted signal and the causes. With them that signal (never the whole log) goes to the model, which returns a plain-language explanation and one next step, in separate fields.

Returns: JSON {mode, source, stats: {chars, lines, truncated, original_chars}, signal: {error: {type, message} | null, errors, command: {command, source} | null, exit_code, frames: [{raw, file, line, column, exists, in_workspace, in_repo, internal}], code_frames}, causes: [{cause, rule, confidence, evidence, next}], clean, summary, explanation?, next_step?, parsed?, provider?, model?, usage?, latency_ms?, hint}.

\`exists: true\` means the path was found on disk and \`file\` is relative to the workspace (or the repository root when the file sits outside it); the rest are exactly what the log said. \`code_frames\` keeps only the resolved frames inside the workspace, in stack order. \`causes\` matches patterns — module not found, type error, assertion, network, permission, missing file, syntax, port in use, undefined access, out of memory, non-zero exit — and each carries the lines it matched and a next step. A log with no error is not a failure: \`clean: true\`, no causes and a summary saying so.

The causes are heuristics from the text, not a diagnosis: they point at where to look. Model mode explains the extracted facts and cannot add frames that were not found.

Errors: neither text nor path, both at once, an empty log, a path outside the workspace or missing, a folder outside the workspace, a provider named without a model, a provider that refuses the key.`,
      inputSchema: {
        text: z.string().min(1).max(200_000).optional().describe('Stack trace, build log or test output'),
        path: z.string().min(1).max(500).optional().describe('Workspace log file to read instead'),
        cwd: z.string().max(500).default('.').describe('Folder used to resolve relative frames'),
        max_frames: z.number().int().min(1).max(50).default(8).describe('Frames kept'),
        max_chars: z.number().int().min(500).max(200_000).default(40_000).describe('Characters of the log read'),
        ...modelArgs,
      },
      annotations: readOnlyUnlessModel,
    },
    async (args) =>
      result(
        await runExplainError(deps, {
          ...(args.text !== undefined ? { text: args.text } : {}),
          ...(args.path !== undefined ? { path: args.path } : {}),
          cwd: args.cwd,
          maxFrames: args.max_frames,
          maxChars: args.max_chars,
          ...(args.provider ? { provider: args.provider } : {}),
          ...(args.model ? { model: args.model } : {}),
          ...(args.base_url ? { baseUrl: args.base_url } : {}),
        }),
      ),
  )

  server.registerTool(
    'changelog_draft',
    {
      title: 'Draft release notes from git history',
      description: `Turn the commits of a range into release notes: breaking changes first, then features, fixes, performance, refactoring, documentation, tests, chores and anything that is not a conventional commit.

Args:
  - cwd (string): folder inside the workspace, default ".". The repository is found upwards from it.
  - from (string): the start of the range, e.g. a tag or a commit. Default: the last tag, or the recent commits when there is no tag.
  - to (string): the end of the range, default "HEAD".
  - path (string): limit the history to this pathspec (a file, a folder or a glob git understands).
  - limit (number): commits considered when there is no tag, 1-1000. Default 200.
  - provider / model / base_url: optional. Without them the grouping and the Markdown are computed from git alone. With them the grouped commits go to the model, which may reword the lines; the sections, entries and order still come from git, and \`local_markdown\` keeps the unmodified version.

Returns: JSON {mode, root, range: {from, to, kind: "explicit" | "tag" | "recent"}, counts: {commits, breaking, conventional}, breaking: [...], sections: [{type, title, entries}], summary, stats: {commits, limit, truncated}, markdown, local_markdown?, provider?, model?, usage?, latency_ms?, hint}.

Each entry carries the hash, the short hash, the author, the date, the whole subject, the description without its prefix, the type, the scope from the conventional prefix, and breaking when the commit had a \`!\` or a \`BREAKING CHANGE:\` paragraph (whose text is kept as breakNote).

Read-only: nothing is tagged, committed or written, and no file is created. An empty range is a success with zero commits and a Markdown note saying so; a repository with no commits yet is the same. Staged changes are not history and do not appear.

Errors: no git executable, not a repository, a folder or path outside the workspace, a \`from\` or \`to\` that is not a revision, a provider named without a model, a provider that refuses the key.`,
      inputSchema: {
        cwd: z.string().max(500).default('.').describe('Folder inside the workspace'),
        from: z.string().min(1).max(200).optional().describe('Start of the range (tag, branch or hash)'),
        to: z.string().min(1).max(200).optional().describe('End of the range'),
        path: z.string().max(500).optional().describe('Pathspec to limit the history to'),
        limit: z.number().int().min(1).max(1_000).default(200).describe('Commits considered without a tag'),
        ...modelArgs,
      },
      annotations: readOnlyUnlessModel,
    },
    async (args) =>
      result(
        await runChangelog(deps, {
          cwd: args.cwd,
          ...(args.from !== undefined ? { from: args.from } : {}),
          ...(args.to !== undefined ? { to: args.to } : {}),
          ...(args.path !== undefined ? { path: args.path } : {}),
          limit: args.limit,
          ...(args.provider ? { provider: args.provider } : {}),
          ...(args.model ? { model: args.model } : {}),
          ...(args.base_url ? { baseUrl: args.base_url } : {}),
        }),
      ),
  )
}
