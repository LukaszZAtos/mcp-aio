import { RefreshCw, Terminal } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'

interface ToolPreview {
  name: string
  title: string
  description: string
  contentLanguage: string
}

interface ToolLanguageResponse {
  languages: string[]
  lang: string
  requested: string
  summary: { tools: number; prompts: number; resources: number; resourceTemplates: number }
  tools: ToolPreview[]
  tool: ToolPreview | null
}

const FALLBACK_LANGUAGES = ['en', 'pl', 'de', 'es', 'fr', 'uk']

function supportedLanguage(raw: string, languages: string[]): string {
  const base = raw.toLowerCase().split('-')[0] ?? 'en'
  return languages.includes(base) ? base : 'en'
}

export function ToolLanguagePreviewPanel() {
  const browserLanguage = typeof navigator !== 'undefined' ? navigator.language : 'en'
  const [languages, setLanguages] = useState<string[]>(FALLBACK_LANGUAGES)
  const [selectedLang, setSelectedLang] = useState<string>(() => supportedLanguage(browserLanguage, FALLBACK_LANGUAGES))
  const [selectedTool, setSelectedTool] = useState<string>('memory_set')
  const [data, setData] = useState<ToolLanguageResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (lang: string, tool: string) => {
    setLoading(true)
    try {
      const res = await apiRequest<Partial<ToolLanguageResponse> | null>(
        `/api/tool-language?lang=${encodeURIComponent(lang)}&tool=${encodeURIComponent(tool)}`,
      )
      if (!res || typeof res !== 'object' || !res.summary || !Array.isArray(res.tools) || typeof res.lang !== 'string') {
        throw new Error(__t('r588.lang.error'))
      }
      const valid = res as ToolLanguageResponse
      setData(valid)
      if (Array.isArray(valid.languages) && valid.languages.length > 0) setLanguages(valid.languages)
      setSelectedLang(valid.lang)
      if (valid.tool?.name) setSelectedTool(valid.tool.name)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r588.lang.error'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(selectedLang, selectedTool)
  }, [load, selectedLang, selectedTool])

  const preview = data?.tool ?? null
  const agentView = preview
    ? JSON.stringify(
        {
          name: preview.name,
          title: preview.title,
          description: preview.description,
          _meta: { 'io.modelcontextprotocol/contentLanguage': preview.contentLanguage },
        },
        null,
        2,
      )
    : ''

  return (
    <section className="bg-surface border border-line rounded-lg p-5 space-y-3" data-testid="r588-tool-language">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-accent" />
          <h2 className="text-sm font-semibold font-mono">{__t('r588.lang.heading')}</h2>
        </div>
        <span className="text-[11px] font-mono text-muted-ink" data-testid="r588-browser-language">
          {__t('r588.lang.browser', { lang: browserLanguage })}
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-3 font-mono text-xs">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-muted-ink">{__t('r588.lang.select')}</span>
          <select
            className="bg-raised border border-line rounded px-2 py-1.5 text-xs font-mono text-ink"
            value={selectedLang}
            onChange={(event) => setSelectedLang(event.target.value)}
            data-testid="r588-language-select"
            aria-label={__t('r588.lang.select')}
          >
            {languages.map((code) => (
              <option key={code} value={code}>
                {code} · {__t(`language.${code}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-muted-ink">{__t('r588.lang.tool')}</span>
          <select
            className="bg-raised border border-line rounded px-2 py-1.5 text-xs font-mono text-ink"
            value={selectedTool}
            onChange={(event) => setSelectedTool(event.target.value)}
            data-testid="r588-tool-select"
            aria-label={__t('r588.lang.tool')}
          >
            {(data?.tools ?? []).map((tool) => (
              <option key={tool.name} value={tool.name}>
                {tool.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => void load(selectedLang, selectedTool)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-line hover:bg-raised text-ink"
          data-testid="r588-refresh"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          {__t('r588.lang.preview')}
        </button>
        {data && data.summary && (
          <span className="text-[11px] text-muted-ink" data-testid="r588-catalog-counts">
            {__t('r588.lang.counts', {
              tools: data.summary.tools,
              prompts: data.summary.prompts,
              resources: data.summary.resources,
              templates: data.summary.resourceTemplates,
            })}
          </span>
        )}
      </div>

      {error && <p className="text-xs text-danger font-mono">{error}</p>}
      {!error && !preview && <p className="text-xs text-muted-ink font-mono">{__t('r588.lang.loading')}</p>}
      {preview && (
        <div className="rounded-md border border-line bg-raised p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-muted-ink">
            <span className="text-accent">acceptLanguage: {selectedLang}</span>
            <span>·</span>
            <span>contentLanguage: {preview.contentLanguage}</span>
            <span>·</span>
            <span>{preview.name}</span>
          </div>
          <pre
            className="text-[11px] leading-relaxed font-mono text-ink whitespace-pre-wrap break-words"
            data-testid="r588-agent-preview"
          >
            {agentView}
          </pre>
        </div>
      )}
    </section>
  )
}
