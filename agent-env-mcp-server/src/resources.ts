import { ResourceTemplate } from '@modelcontextprotocol/server'
import type { McpServer } from '@modelcontextprotocol/server'

import type { Config } from './config.js'
import { buildSetupRecipe } from './lib/setup-recipe.js'
import { MANUAL } from './manual.js'
import type { MemoryStore } from './store/memory.js'
import type { SkillStore } from './store/skills.js'

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

/** Memory notes, skills and the setup recipe are readable by URI, so a host can attach them without a tool call. */
export function registerResources(server: McpServer, config: Config, memory: MemoryStore, skills: SkillStore): void {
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
    'setup',
    'agentenv://setup',
    {
      title: 'MCP connection setup recipe',
      description:
        'Machine-readable connection recipe: endpoint with profile gateway, OAuth 2.1 metadata, scope mcp:call, resources and next steps. Same contract as /.well-known/mcp-setup.json.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const base = (process.env.APP_URL?.trim() || config.deployUrl).replace(/\/+$/, '')
      const recipe = buildSetupRecipe({ baseUrl: base, version: config.version })
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(recipe, null, 2) }],
      }
    },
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
}
