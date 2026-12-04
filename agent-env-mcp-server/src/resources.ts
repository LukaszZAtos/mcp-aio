import { ResourceTemplate } from '@modelcontextprotocol/server'
import type { McpServer } from '@modelcontextprotocol/server'

import type { Config } from './config.js'
import { MANUAL } from './manual.js'
import type { InferenceProviderStore } from './store/inference.js'
import type { MemoryStore } from './store/memory.js'
import type { PromptStore } from './store/prompts.js'
import type { RagStore } from './store/rag.js'
import type { SkillStore } from './store/skills.js'
import type { WorkflowStore } from './store/workflows.js'

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

/** Memory notes, skills, RAG collections, workflows, providers and prompts are readable by URI. */
export function registerResources(
  server: McpServer,
  _config: Config,
  memory: MemoryStore,
  skills: SkillStore,
  extra?: {
    rag?: RagStore
    workflows?: WorkflowStore
    inference?: InferenceProviderStore
    prompts?: PromptStore
  },
): void {
  server.registerResource(
    'manual',
    'agentenv://manual',
    {
      title: 'Environment manual',
      description: 'How memory, skills, file tools and the sandbox work, and how to work in this environment.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: MANUAL }] }),
  )

  server.registerResource(
    'memory-note',
    new ResourceTemplate('agentenv://memory/{key}', {
      list: async () => {
        const records = await memory.list()
        return {
          resources: records.map((record) => ({
            uri: `agentenv://memory/${encodeURIComponent(record.key)}`,
            name: record.key,
            title: record.key,
            description: record.tags.length > 0 ? `tags: ${record.tags.join(', ')}` : undefined,
            mimeType: 'application/json',
          })),
        }
      },
      complete: {
        key: async (value) => {
          const records = await memory.list()
          return records
            .map((record) => record.key)
            .filter((key) => key.toLowerCase().includes(value.toLowerCase()))
            .slice(0, 20)
        },
      },
    }),
    {
      title: 'Memory note',
      description: 'One saved memory note, addressed by its exact key.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const key = decodeURIComponent(first(variables.key))
      const record = await memory.get(key)
      if (!record) throw new Error(`No memory stored under "${key}".`)
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(record, null, 2) }] }
    },
  )

  server.registerResource(
    'skill',
    new ResourceTemplate('agentenv://skills/{name}', {
      list: async () => {
        const all = await skills.list()
        return {
          resources: all.map((skill) => ({
            uri: `agentenv://skills/${encodeURIComponent(skill.slug)}`,
            name: skill.name,
            title: skill.name,
            description: skill.description,
            mimeType: 'text/markdown',
          })),
        }
      },
      complete: {
        name: async (value) => {
          const all = await skills.list()
          return all
            .map((skill) => skill.slug)
            .filter((slug) => slug.includes(value.toLowerCase()))
            .slice(0, 20)
        },
      },
    }),
    {
      title: 'Skill',
      description: 'A saved skill: frontmatter, instructions and the list of its extra files.',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const name = decodeURIComponent(first(variables.name))
      const skill = await skills.read(name)
      if (!skill) throw new Error(`No skill named "${name}".`)
      const files = skill.files.filter((file) => file !== 'SKILL.md')
      const text = [
        `---`,
        `name: ${skill.name}`,
        `description: ${skill.description}`,
        `updated: ${skill.updatedAt}`,
        `---`,
        '',
        skill.instructions,
        '',
        ...(files.length > 0 ? ['## Files', '', ...files.map((file) => `- ${file}`)] : []),
      ].join('\n')
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text }] }
    },
  )

  if (extra?.rag) {
    const rag = extra.rag
    server.registerResource(
      'rag-collections',
      'agentenv://rag/collections',
      {
        title: 'Local RAG knowledge collections',
        description: 'Summary of indexed RAG collections and documents.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const res = await rag.listCollections()
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(res, null, 2) }] }
      },
    )
  }

  if (extra?.workflows) {
    const workflows = extra.workflows
    server.registerResource(
      'workflows-catalog',
      'agentenv://workflows',
      {
        title: 'Saved MCP/AI workflows',
        description: 'All multi-step workflow definitions stored in MCP-AIO.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const list = await workflows.list()
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(list, null, 2) }] }
      },
    )
  }

  if (extra?.inference) {
    const inference = extra.inference
    server.registerResource(
      'ai-providers',
      'agentenv://providers',
      {
        title: 'Configured AI inference providers',
        description: 'Configured inference APIs (public metadata only, never exposing secret keys).',
        mimeType: 'application/json',
      },
      async (uri) => {
        const state = await inference.list()
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(state, null, 2) }] }
      },
    )
  }

  if (extra?.prompts) {
    const prompts = extra.prompts
    server.registerResource(
      'prompt-template',
      new ResourceTemplate('agentenv://prompts/{slug}', {
        list: async () => {
          const all = await prompts.list()
          return {
            resources: all.map((p) => ({
              uri: `agentenv://prompts/${encodeURIComponent(p.slug)}`,
              name: p.slug,
              title: p.title,
              description: p.description,
              mimeType: 'application/json',
            })),
          }
        },
        complete: {
          slug: async (value) => {
            const all = await prompts.list()
            return all
              .map((p) => p.slug)
              .filter((s) => s.includes(value.toLowerCase()))
              .slice(0, 20)
          },
        },
      }),
      {
        title: 'Reusable prompt template',
        description: 'A reusable MCP prompt template and its argument schema.',
        mimeType: 'application/json',
      },
      async (uri, variables) => {
        const slug = decodeURIComponent(first(variables.slug))
        const item = await prompts.get(slug)
        if (!item) throw new Error(`No prompt template named "${slug}".`)
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(item, null, 2) }] }
      },
    )
  }
}
