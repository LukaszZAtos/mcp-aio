import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import type { ArtifactSpillStore } from '../store/artifacts.js'
import type { ContextGuardService } from '../store/context-guard.js'

export function registerArtifactTools(
  server: McpServer,
  deps: {
    artifacts: ArtifactSpillStore
    contextGuard: ContextGuardService
  },
  context: { sessionId: string; agent: string; ownerId?: string | null; artifactOperator?: boolean },
): void {
  server.registerTool(
    'artifact_list',
    {
      title: 'List spilled tool output artifacts and saved context stats',
      description:
        'List immutable SHA-256 artifacts created when oversized MCP tool outputs were automatically spilled out of context to prevent context-window bloat, along with Context Guard savings telemetry.',
      inputSchema: z.object({
        sessionId: z.string().max(80).optional().describe('Optional filter by MCP sessionId'),
        tool: z.string().max(120).optional().describe('Optional filter by source tool name'),
        limit: z.number().int().min(1).max(100).optional().default(30),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const access = { ownerId: context.ownerId ?? null, operator: context.artifactOperator === true }
        const [items, stats, guardStatus] = await Promise.all([
          deps.artifacts.list({
            sessionId: args.sessionId,
            tool: args.tool,
            limit: args.limit,
            access,
          }),
          deps.artifacts.stats(access),
          deps.contextGuard.getStatus(),
        ])
        return okJson({
          stats,
          guardConfig: guardStatus.config,
          guardTelemetry: guardStatus.telemetry,
          artifacts: items.map((a) => ({
            id: a.id,
            tool: a.tool,
            sessionId: a.sessionId,
            totalChars: a.totalChars,
            totalLines: a.totalLines,
            savedEstimatedTokens: a.savedEstimatedTokens,
            sha256: a.sha256.slice(0, 16),
            resourceUri: `agentenv://artifacts/${a.id}`,
            createdAt: a.createdAt,
          })),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'artifact_read',
    {
      title: 'Read a paginated line slice from a spilled output artifact',
      description:
        'Inspect a specific line range of a spilled tool output artifact (art_<hex>) without flooding the context window. Returns numbered lines plus nextOffsetLine for cursor pagination.',
      inputSchema: z.object({
        artifactId: z.string().min(6).max(60).describe('Artifact ID (e.g., art_a1b2c3d4e5f60718)'),
        offsetLine: z.number().int().min(1).optional().default(1).describe('1-based starting line number'),
        limitLines: z.number().int().min(1).max(500).optional().default(120).describe('Max lines to return'),
        maxChars: z.number().int().min(500).max(48_000).optional().default(12_000),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const res = await deps.artifacts.readLines(args.artifactId, {
          offsetLine: args.offsetLine,
          limitLines: args.limitLines,
          maxChars: args.maxChars,
          access: { ownerId: context.ownerId ?? null, operator: context.artifactOperator === true },
        })
        if (!res) return fail(`No artifact "${args.artifactId}" found.`)
        return okJson({
          artifactId: res.artifact.id,
          tool: res.artifact.tool,
          offsetLine: res.offsetLine,
          returnedLines: res.returnedLines,
          totalLines: res.totalLines,
          hasMore: res.hasMore,
          nextOffsetLine: res.nextOffsetLine,
          content: res.content,
          maxChars: res.maxChars,
          totalChars: res.totalChars,
          totalBytes: res.totalBytes,
          returnedChars: res.returnedChars,
          truncated: res.truncated,
          lineTruncated: res.lineTruncated,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'artifact_grep',
    {
      title: 'Search inside a spilled output artifact without loading it all',
      description:
        'Search a spilled tool output artifact (art_<hex>) using fast case-insensitive substring matching or safe regex with surrounding context lines.',
      inputSchema: z.object({
        artifactId: z.string().min(6).max(60).describe('Artifact ID (e.g., art_a1b2c3d4e5f60718)'),
        pattern: z.string().min(1).max(200).describe('Search string or safe regex pattern'),
        regex: z
          .boolean()
          .optional()
          .default(false)
          .describe('Interpret pattern as RegExp (default: false, literal substring)'),
        ignoreCase: z.boolean().optional().default(true),
        contextLines: z.number().int().min(0).max(5).optional().default(1),
        maxMatches: z.number().int().min(1).max(100).optional().default(30),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const res = await deps.artifacts.grep(args.artifactId, {
          pattern: args.pattern,
          regex: args.regex,
          ignoreCase: args.ignoreCase,
          contextLines: args.contextLines,
          maxMatches: args.maxMatches,
          access: { ownerId: context.ownerId ?? null, operator: context.artifactOperator === true },
        })
        if (!res) return fail(`No artifact "${args.artifactId}" found.`)
        return okJson({
          artifactId: res.artifact.id,
          tool: res.artifact.tool,
          pattern: res.pattern,
          regex: res.regex,
          totalMatches: res.totalMatches,
          truncated: res.truncated,
          matches: res.matches,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'artifact_delete',
    {
      title: 'Delete a spilled artifact from storage',
      description: 'Permanently delete a spilled output artifact from .agent-env/artifacts.',
      inputSchema: z.object({
        artifactId: z.string().min(6).max(60),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const removed = await deps.artifacts.remove(args.artifactId, { ownerId: context.ownerId ?? null, operator: context.artifactOperator === true })
        if (!removed) return fail(`No artifact "${args.artifactId}" found.`)
        return okJson({
          removed: true,
          artifactId: args.artifactId,
          actor: context.agent,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
