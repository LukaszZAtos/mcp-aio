import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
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
      title: 'Przegląd kodu i bezpieczeństwa',
      description: 'Strukturalny przegląd zmian Git lub wskazanego modułu pod kątem błędów, wydajności i bezpieczeństwa.',
      category: 'engineering',
      template:
        'Przeprowadź rygorystyczny przegląd kodu dla zakresu: {{target}}.\nSkup się szczególnie na: {{focus}}.\n\nWymagania:\n1. Odczytaj bieżący diff lub pliki za pomocą git_diff / fs_read.\n2. Wypisz konkretne ryzyka (krytyczne, średnie, drobne) wraz z nazwą pliku i numerem linii.\n3. Zaproponuj minimalne poprawki bez zbędnej refaktoryzacji.',
      arguments: [
        { name: 'target', description: 'Ścieżka pliku, katalogu lub brancha', required: true },
        { name: 'focus', description: 'Główny obszar kontroli', required: false, defaultValue: 'poprawność logiki, bezpieczeństwo i obsługa błędów' },
      ],
      builtin: true,
      author: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      slug: 'bug-triage',
      title: 'Diagnoza błędu i root-cause',
      description: 'Systematyczne śledzenie przyczyny źródłowej błędu z użyciem RAG, śladów i testów.',
      category: 'debugging',
      template:
        'Zdiagnozuj problem: {{symptom}}.\nKontekst / komponent: {{component}}.\n\nKroki:\n1. Przeszukaj bazę wiedzy (rag_search) i pliki (fs_grep) pod kątem powiązanego kodu.\n2. Sprawdź ostatnie ślady narzędzi (trace_query) lub logi procesów (process_logs).\n3. Sformułuj hipotezę przyczyny źródłowej popartą dowodami oraz plan weryfikacji testem.',
      arguments: [
        { name: 'symptom', description: 'Objaw lub komunikat błędu', required: true },
        { name: 'component', description: 'Dotknięty moduł', required: false, defaultValue: 'cała aplikacja' },
      ],
      builtin: true,
      author: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      slug: 'architecture-audit',
      title: 'Audyt architektury projektu',
      description: 'Tworzy mapę komponentów, zależności oraz długu technicznego na podstawie indeksowanego repozytorium.',
      category: 'architecture',
      template:
        'Wykonaj audyt architektury dla projektu w zakresie: {{scope}}.\nWykorzystaj env_overview, rag_search oraz fs_list.\nPrzygotuj zwięzły raport:\n- Główne moduły i przepływ danych\n- Wąskie gardła i ryzyka\n- 3 priorytetowe usprawnienia z największym zwrotem.',
      arguments: [
        { name: 'scope', description: 'Obszar audytu (np. backend, frontend, całość)', required: false, defaultValue: 'całe repozytorium' },
      ],
      builtin: true,
      author: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      slug: 'release-notes',
      title: 'Notatki wydania (Changelog)',
      description: 'Generuje czytelne notatki wydania z historii commitów Git.',
      category: 'release',
      template:
        'Na podstawie ostatnich {{commits}} commitów (git_log) wygeneruj zwięzłe notatki wydania w języku {{language}} z podziałem na: Nowe funkcje, Poprawki, Zmiany techniczne.',
      arguments: [
        { name: 'commits', description: 'Liczba ostatnich commitów', required: false, defaultValue: '15' },
        { name: 'language', description: 'Język raportu', required: false, defaultValue: 'polskim' },
      ],
      builtin: true,
      author: 'system',
      createdAt: now,
      updatedAt: now,
    },
  ]
}

export class PromptStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const raw = await readTextFile(this.filePath)
    if (raw === null) {
      await this.writeFile({ version: 1, prompts: builtinPrompts() })
    }
  }

  private async readFile(): Promise<PromptsFile> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return { version: 1, prompts: builtinPrompts() }
    try {
      const parsed = JSON.parse(raw) as Partial<PromptsFile> | null
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.prompts)) {
        return { version: 1, prompts: builtinPrompts() }
      }
      return { version: 1, prompts: parsed.prompts }
    } catch {
      return { version: 1, prompts: builtinPrompts() }
    }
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
    const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-')
    if (!SLUG_RE.test(slug)) {
      throw new Error('Slug promptu musi zawierać 2–64 znaki (małe litery, cyfry, "-" lub "_").')
    }
    if (slug === 'briefing') {
      throw new Error('Slug "briefing" jest zarezerwowany dla wbudowanego promptu sesji MCP.')
    }
    const title = input.title.trim().slice(0, 120)
    const template = input.template.trim()
    if (!title || !template) {
      throw new Error('Tytuł i treść szablonu promptu są wymagane.')
    }
    if (template.length > 24_000) {
      throw new Error('Szablon promptu przekracza maksymalną długość 24 000 znaków.')
    }

    const detectedVars = extractTemplateVariables(template)
    const providedMap = new Map((input.arguments ?? []).map((a) => [a.name.trim(), a]))
    const args: PromptArgumentSpec[] = detectedVars.map((name) => {
      const provided = providedMap.get(name)
      return {
        name,
        description: provided?.description?.trim() || `Parametr ${name}`,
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
        throw new Error('Wbudowanego szablonu promptu nie można usunąć — możesz go zmodyfikować.')
      }
      data.prompts = data.prompts.filter((p) => p.slug !== clean)
      await this.writeFile(data)
      return true
    })
  }
}
