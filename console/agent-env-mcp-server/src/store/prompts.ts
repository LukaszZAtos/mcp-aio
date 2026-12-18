import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'

export interface PromptArgumentSpec {
  name: string
  description: string
  required: boolean
  defaultValue?: string
}

export interface PromptTemplateRecord {
  slug: string
  title: string
  description: string
  category: string
  template: string
  arguments: PromptArgumentSpec[]
  builtin: boolean
  author: string
  createdAt: string
  updatedAt: string
}

interface PromptsFile {
  version: 1
  prompts: PromptTemplateRecord[]
}

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/

export function extractTemplateVariables(template: string): string[] {
  const vars = new Set<string>()
  const re = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(template)) !== null) {
    if (m[1]) vars.add(m[1])
  }
  return [...vars]
}

export function renderPromptTemplate(
  record: PromptTemplateRecord,
  values: Record<string, string> = {},
): { rendered: string; missingRequired: string[] } {
  const missingRequired: string[] = []
  const defaults = new Map(record.arguments.map((a) => [a.name, a]))

  for (const arg of record.arguments) {
    const provided = values[arg.name]?.trim()
    if (arg.required && !provided && !arg.defaultValue) {
      missingRequired.push(arg.name)
    }
  }

  const rendered = record.template.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_m, varName: string) => {
    const provided = values[varName]
    if (provided !== undefined && provided !== '') return provided
    const spec = defaults.get(varName)
    if (spec?.defaultValue) return spec.defaultValue
    return ''
  })

  return { rendered, missingRequired }
}

function builtinPrompts(): PromptTemplateRecord[] {
  const now = '2026-01-01T00:00:00.000Z'
  return [
    {
      slug: 'code-review',
      title: 'Code and security review',
      description: 'Structural review of Git changes or the given module for bugs, performance and security.',
      category: 'engineering',
      template:
        'Run a rigorous code review for the scope: {{target}}.\nFocus especially on: {{focus}}.\n\nRequirements:\n1. Read the current diff or files with git_diff / fs_read.\n2. List the concrete risks (critical, medium, minor) with the file name and line number.\n3. Propose minimal fixes without needless refactoring.',
      arguments: [
        {
          name: 'target',
          description: 'File, directory or branch path',
          required: true,
        },
        {
          name: 'focus',
          description: 'Main control area',
          required: false,
          defaultValue: 'logic correctness, security and error handling',
        },
      ],
      builtin: true,
      author: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      slug: 'bug-triage',
      title: 'Error diagnosis and root cause',
      description: 'Systematic root cause tracking with RAG, traces and tests.',
      category: 'debugging',
      template:
        'Diagnose the problem: {{symptom}}.\nContext / component: {{component}}.\n\nSteps:\n1. Search the knowledge base (rag_search) and the files (fs_grep) for related code.\n2. Check the recent tool traces (trace_query) or the process logs (process_logs).\n3. Form a root cause hypothesis backed by evidence and a test verification plan.',
      arguments: [
        {
          name: 'symptom',
          description: 'Symptom or error message',
          required: true,
        },
        {
          name: 'component',
          description: 'Affected module',
          required: false,
          defaultValue: 'whole application',
        },
      ],
      builtin: true,
      author: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      slug: 'architecture-audit',
      title: 'Project architecture audit',
      description: 'Maps the components, dependencies and technical debt from the indexed repository.',
      category: 'architecture',
      template:
        'Audit the project architecture for the scope: {{scope}}.\nUse env_overview, rag_search and fs_list.\nPrepare a concise report:\n- Main modules and data flow\n- Bottlenecks and risks\n- 3 priority improvements with the highest return.',
      arguments: [
        {
          name: 'scope',
          description: 'Audit area (for example backend, frontend, all)',
          required: false,
          defaultValue: 'whole repository',
        },
      ],
      builtin: true,
      author: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      slug: 'release-notes',
      title: 'Release notes (changelog)',
      description: 'Generates readable release notes from the Git commit history.',
      category: 'release',
      template:
        'From the last {{commits}} commits (git_log) generate concise release notes in the language {{language}}, split into: New features, Fixes, Technical changes.',
      arguments: [
        {
          name: 'commits',
          description: 'Number of recent commits',
          required: false,
          defaultValue: '15',
        },
        {
          name: 'language',
          description: 'Report language',
          required: false,
          defaultValue: 'English',
        },
      ],
      builtin: true,
      author: 'system',
      createdAt: now,
      updatedAt: now,
    },
  ]
}

function isPromptsFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<PromptsFile>).prompts)
}

export class PromptStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const read = await readJsonStateFile(this.filePath, { store: 'prompts', validate: isPromptsFile })
    if (read.ok && read.missing) {
      await this.writeFile({ version: 1, prompts: builtinPrompts() })
    }
  }

  private async readFile(): Promise<PromptsFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'prompts', validate: isPromptsFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, prompts: builtinPrompts() }
    const parsed = read.value as PromptsFile
    return { version: 1, prompts: parsed.prompts }
  }

  private async writeFile(data: PromptsFile): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(data, null, 2)}\n`)
  }

  async list(): Promise<PromptTemplateRecord[]> {
    const data = await this.readFile()
    return [...data.prompts].sort((a, b) => a.slug.localeCompare(b.slug))
  }

  async get(slug: string): Promise<PromptTemplateRecord | null> {
    const clean = slug.trim().toLowerCase()
    const data = await this.readFile()
    return data.prompts.find((p) => p.slug === clean) ?? null
  }

  async save(input: {
    slug: string
    title: string
    description?: string
    category?: string
    template: string
    arguments?: PromptArgumentSpec[]
    author?: string
  }): Promise<PromptTemplateRecord> {
    const slug = input.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
    if (!SLUG_RE.test(slug)) {
      throw new Error('The prompt slug must be 2-64 characters (lowercase letters, digits, "-" or "_").')
    }
    if (slug === 'briefing') {
      throw new Error('The slug "briefing" is reserved for the built-in MCP session prompt.')
    }
    const title = input.title.trim().slice(0, 120)
    const template = input.template.trim()
    if (!title || !template) {
      throw new Error('The prompt template title and body are required.')
    }
    if (template.length > 24_000) {
      throw new Error('The prompt template exceeds the maximum length of 24000 characters.')
    }

    const detectedVars = extractTemplateVariables(template)
    const providedMap = new Map((input.arguments ?? []).map((a) => [a.name.trim(), a]))
    const args: PromptArgumentSpec[] = detectedVars.map((name) => {
      const provided = providedMap.get(name)
      return {
        name,
        description: provided?.description?.trim() || `Parameter ${name}`,
        required: provided?.required ?? !provided?.defaultValue,
        defaultValue: provided?.defaultValue?.trim() || undefined,
      }
    })

    return withLock(this.lockDir, 'prompts', async () => {
      const data = await this.readFile()
      const now = new Date().toISOString()
      const idx = data.prompts.findIndex((p) => p.slug === slug)
      const existing = idx >= 0 ? data.prompts[idx]! : null

      const record: PromptTemplateRecord = {
        slug,
        title,
        description: (input.description ?? '').trim().slice(0, 400),
        category: (input.category ?? 'custom').trim().slice(0, 40) || 'custom',
        template,
        arguments: args,
        builtin: existing?.builtin ?? false,
        author: input.author?.trim() || 'operator',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }

      if (idx >= 0) {
        data.prompts[idx] = record
      } else {
        data.prompts.push(record)
      }
      await this.writeFile(data)
      return record
    })
  }

  async delete(slug: string): Promise<boolean> {
    const clean = slug.trim().toLowerCase()
    return withLock(this.lockDir, 'prompts', async () => {
      const data = await this.readFile()
      const target = data.prompts.find((p) => p.slug === clean)
      if (!target) return false
      if (target.builtin) {
        throw new Error('A built-in prompt template cannot be deleted, but you can modify it.')
      }
      data.prompts = data.prompts.filter((p) => p.slug !== clean)
      await this.writeFile(data)
      return true
    })
  }
}
