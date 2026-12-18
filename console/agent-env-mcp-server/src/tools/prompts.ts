import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { renderPromptTemplate, type PromptStore } from '../store/prompts.js'

export function registerPromptTools(
  server: McpServer,
  prompts: PromptStore,
  context: { agent: string },
): void {
  server.registerTool(
    'prompt_list',
    {
      title: 'List reusable MCP prompt templates',
      description:
        'List all reusable prompt templates stored in MCP-AIO. Read one with prompt_get, render it with prompt_render, or render it by slug through the native MCP prompt "template"; native prompts/list lists only the fixed built-in prompts.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const items = await prompts.list()
        return okJson({ count: items.length, prompts: items })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'prompt_get',
    {
      title: 'Read a prompt template by slug',
      description: 'Return full template content and argument definitions for a prompt.',
      inputSchema: z.object({
        slug: z.string().min(1).max(64),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const item = await prompts.get(args.slug)
        if (!item) return fail(`Prompt "${args.slug}" not found.`)
        return okJson(item)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'prompt_save',
    {
      title: 'Create or update a reusable MCP prompt template',
      description:
        'Save a prompt template using {{variable}} placeholders. Variables are auto-detected and returned on the saved record; read them with prompt_get or pass variables_json to the native MCP prompt "template".',
      inputSchema: z.object({
        slug: z.string().min(2).max(64),
        title: z.string().min(1).max(120),
        description: z.string().max(400).optional(),
        category: z.string().max(40).optional(),
        template: z.string().min(1).max(24_000),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const saved = await prompts.save({
          slug: args.slug,
          title: args.title,
          description: args.description,
          category: args.category,
          template: args.template,
          author: context.agent,
        })
        return okJson(saved)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'prompt_render',
    {
      title: 'Render a prompt template with arguments',
      description: 'Substitute {{variable}} placeholders in a saved prompt template and return the rendered prompt text.',
      inputSchema: z.object({
        slug: z.string().min(1).max(64),
        arguments: z.record(z.string(), z.string()).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const item = await prompts.get(args.slug)
        if (!item) return fail(`Prompt "${args.slug}" not found.`)
        const result = renderPromptTemplate(item, args.arguments ?? {})
        return okJson({ slug: item.slug, title: item.title, ...result })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'prompt_delete',
    {
      title: 'Delete a custom prompt template',
      description: 'Remove a non-builtin prompt template by slug.',
      inputSchema: z.object({
        slug: z.string().min(1).max(64),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const deleted = await prompts.delete(args.slug)
        if (!deleted) return fail(`Prompt "${args.slug}" not found.`)
        return okJson({ deleted: true, slug: args.slug })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )
}
