import {
  Check,
  Code2,
  Copy,
  FileCode2,
  FolderGit2,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe } from '../lib/api'
import type {
  McpPluginGeneratedFile,
  McpPluginScaffoldResult,
  McpPluginScaffoldTemplate,
  McpPluginTemplateId,
  McpPluginToolSpec,
} from '../types'

interface McpPluginScaffolderPanelProps {
  onPrefillBridgeRegistration?: (draft: {
    name: string
    transport: 'stdio' | 'streamable-http'
    command: string | null
    args: string[]
    url: string | null
  }) => void
}

export function McpPluginScaffolderPanel({
  onPrefillBridgeRegistration,
}: McpPluginScaffolderPanelProps) {
  const [templates, setTemplates] = useState<McpPluginScaffoldTemplate[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<McpPluginTemplateId>('stdio-tool-server')
  const [serverName, setServerName] = useState<string>('team-code-metrics-mcp')
  const [packageName, setPackageName] = useState<string>('@mcp-team/code-metrics-server')
  const [version, setVersion] = useState<string>('0.1.0')
  const [transport, setTransport] = useState<'stdio' | 'streamable-http'>('stdio')
  const [targetDirectory, setTargetDirectory] = useState<string>('mcp-plugins/team-code-metrics-mcp')
  const [includeResourceProvider, setIncludeResourceProvider] = useState<boolean>(true)
  const [includePromptTemplates, setIncludePromptTemplates] = useState<boolean>(true)
  const [includePolicyGateComments, setIncludePolicyGateComments] = useState<boolean>(true)
  const [toolsDraft, setToolsDraft] = useState<McpPluginToolSpec[]>([])

  const [scaffoldResult, setScaffoldResult] = useState<McpPluginScaffoldResult | null>(null)
  const [selectedFilePath, setSelectedFilePath] = useState<string>('src/index.ts')
  const [loading, setLoading] = useState<boolean>(true)
  const [generating, setGenerating] = useState<boolean>(false)
  const [materializing, setMaterializing] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const runGenerateScaffold = useCallback(
    async (overrideInput?: {
      templateId: McpPluginTemplateId
      serverName: string
      packageName: string
      version: string
      transport: 'stdio' | 'streamable-http'
      targetDirectory: string
      tools: McpPluginToolSpec[]
    }) => {
      setGenerating(true)
      setError(null)
      try {
        const res = await apiRequest<{ scaffold: McpPluginScaffoldResult }>(
          '/api/mcp/plugin-scaffolder/generate',
          {
            method: 'POST',
            body: {
              templateId: overrideInput?.templateId ?? selectedTemplateId,
              serverName: overrideInput?.serverName ?? serverName,
              packageName: overrideInput?.packageName ?? packageName,
              version: overrideInput?.version ?? version,
              transport: overrideInput?.transport ?? transport,
              targetDirectory: overrideInput?.targetDirectory ?? targetDirectory,
              includeResourceProvider,
              includePromptTemplates,
              includePolicyGateComments,
              tools: overrideInput?.tools ?? toolsDraft,
            },
          },
        )
        setScaffoldResult(res.scaffold)
        if (!res.scaffold.files.some((f) => f.relativePath === selectedFilePath)) {
          setSelectedFilePath(res.scaffold.files[0]?.relativePath ?? 'src/index.ts')
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Nie udało się wygenerować szkieletu TypeScript serwera MCP.')
      } finally {
        setGenerating(false)
      }
    },
    [
      selectedTemplateId,
      serverName,
      packageName,
      version,
      transport,
      targetDirectory,
      includeResourceProvider,
      includePromptTemplates,
      includePolicyGateComments,
      toolsDraft,
      selectedFilePath,
    ],
  )

  const loadTemplates = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiRequest<{ templates: McpPluginScaffoldTemplate[] }>(
        '/api/mcp/plugin-scaffolder/templates',
      )
      setTemplates(res.templates)
      const initial = res.templates.find((t) => t.id === 'stdio-tool-server') ?? res.templates[0]
      if (initial) {
        setSelectedTemplateId(initial.id)
        setServerName(initial.defaultServerName)
        setPackageName(initial.defaultPackageName)
        setTransport(initial.transport)
        setTargetDirectory(initial.defaultTargetDirectory)
        setToolsDraft(initial.defaultTools)
        await runGenerateScaffold({
          templateId: initial.id,
          serverName: initial.defaultServerName,
          packageName: initial.defaultPackageName,
          version: '0.1.0',
          transport: initial.transport,
          targetDirectory: initial.defaultTargetDirectory,
          tools: initial.defaultTools,
        })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać szablonów MCP Plugin Scaffolder.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTemplates()
  }, [loadTemplates])

  const handleSelectTemplate = (tmpl: McpPluginScaffoldTemplate) => {
    setSelectedTemplateId(tmpl.id)
    setServerName(tmpl.defaultServerName)
    setPackageName(tmpl.defaultPackageName)
    setTransport(tmpl.transport)
    setTargetDirectory(tmpl.defaultTargetDirectory)
    setToolsDraft(
      tmpl.defaultTools.map((t) => ({
        ...t,
        parameters: t.parameters.map((p) => ({ ...p })),
      })),
    )
    setFeedback(null)
    setError(null)
    void runGenerateScaffold({
      templateId: tmpl.id,
      serverName: tmpl.defaultServerName,
      packageName: tmpl.defaultPackageName,
      version,
      transport: tmpl.transport,
      targetDirectory: tmpl.defaultTargetDirectory,
      tools: tmpl.defaultTools,
    })
  }

  const handleAddToolSpec = () => {
    setToolsDraft((prev) => [
      ...prev,
      {
        name: `custom_team_tool_${prev.length + 1}`,
        title: `Custom Team Tool #${prev.length + 1}`,
        description: 'Wykonywanie dedykowanej operacji domenowej dla zespołu agentów.',
        readOnlyHint: true,
        destructiveHint: false,
        parameters: [
          {
            name: 'targetKey',
            type: 'string',
            required: true,
            description: 'Klucz lub ścieżka zasobu docelowego.',
          },
        ],
      },
    ])
  }

  const handleRemoveToolSpec = (idx: number) => {
    setToolsDraft((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleUpdateToolField = (
    idx: number,
    patch: Partial<Pick<McpPluginToolSpec, 'name' | 'title' | 'description' | 'readOnlyHint' | 'destructiveHint'>>,
  ) => {
    setToolsDraft((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
  }

  const handleGenerateFormSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFeedback(null)
    await runGenerateScaffold()
    setFeedback(`Wygenerowano ustandaryzowany kod TypeScript dla serwera MCP "${serverName}" (${toolsDraft.length} narzędzi).`)
  }

  const handleMaterializeToWorkspace = async () => {
    setMaterializing(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ scaffold: McpPluginScaffoldResult }>(
        '/api/mcp/plugin-scaffolder/materialize',
        {
          method: 'POST',
          body: {
            templateId: selectedTemplateId,
            serverName,
            packageName,
            version,
            transport,
            targetDirectory,
            includeResourceProvider,
            includePromptTemplates,
            includePolicyGateComments,
            tools: toolsDraft,
          },
        },
      )
      setScaffoldResult(res.scaffold)
      setFeedback(
        `Zapisano ${res.scaffold.materializedFilePaths.length} plików szkieletu TypeScript bezpośrednio w workspace (${res.scaffold.targetDirectory}).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać plików wtyczki w workspace.')
    } finally {
      setMaterializing(false)
    }
  }

  const handleCopy = async (key: string, content: string) => {
    await copyTextSafe(content)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000)
  }

  const activeFile: McpPluginGeneratedFile | null =
    scaffoldResult?.files.find((f) => f.relativePath === selectedFilePath) ??
    scaffoldResult?.files[0] ??
    null

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                MCP Plugin Scaffolder (Generator Ustandaryzowanego Boilerplate’u TypeScript dla Serwerów MCP)
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
              Wybierz szablon architektury serwera MCP, dostosuj listę narzędzi i schematy parametrów Zod, a następnie
              wygeneruj kompletny projekt TypeScript (<code>src/index.ts</code>, <code>package.json</code>,{' '}
              <code>tsconfig.json</code>, <code>mcp-bridge-config.json</code>) gotowy do zapisu w Workspace i podpięcia
              w Mostku MCP.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleMaterializeToWorkspace()}
              disabled={materializing || generating}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
            >
              <FolderGit2 className="w-3.5 h-3.5" />
              {materializing ? 'Zapisywanie w Workspace…' : 'Zapisz pliki projektu w Workspace'}
            </button>

            {scaffoldResult && onPrefillBridgeRegistration && (
              <button
                type="button"
                onClick={() => onPrefillBridgeRegistration(scaffoldResult.bridgeRegistrationDraft)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" />
                Przekaż do rejestracji w Mostku MCP
              </button>
            )}
          </div>
        </div>

        {/* Template Selector Grid */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          {templates.map((tmpl) => {
            const isSelected = tmpl.id === selectedTemplateId
            return (
              <button
                key={tmpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tmpl)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-500 dark:border-blue-500'
                    : 'bg-slate-50/70 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {tmpl.transport}
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">
                    {tmpl.defaultTools.length} narz.
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-1.5 line-clamp-1">
                  {tmpl.name}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                  {tmpl.summary}
                </p>
              </button>
            )
          })}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* Main 2-Column Builder & Code Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Plugin Configuration & Tool Specifications */}
        <form
          onSubmit={handleGenerateFormSubmit}
          className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5" />
              <span>Konfiguracja Serwera i Narzędzi MCP</span>
            </h3>
            <button
              type="submit"
              disabled={generating || loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generating ? 'Generowanie…' : 'Odśwież kod TS'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="scaffolder-server-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Nazwa serwera MCP (slug)
              </label>
              <input
                id="scaffolder-server-name"
                type="text"
                value={serverName}
                onChange={(e) => {
                  const val = e.target.value
                  setServerName(val)
                  setTargetDirectory(`mcp-plugins/${val.trim() || 'custom-mcp'}`)
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div>
              <label
                htmlFor="scaffolder-package-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Pakiet NPM
              </label>
              <input
                id="scaffolder-package-name"
                type="text"
                value={packageName}
                onChange={(e) => setPackageName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div>
              <label
                htmlFor="scaffolder-transport"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Transport MCP
              </label>
              <select
                id="scaffolder-transport"
                value={transport}
                onChange={(e) => setTransport(e.target.value as 'stdio' | 'streamable-http')}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              >
                <option value="stdio">stdio (StdioServerTransport)</option>
                <option value="streamable-http">streamable-http (Express + HTTP)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="scaffolder-target-dir"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Katalog docelowy w Workspace
              </label>
              <input
                id="scaffolder-target-dir"
                type="text"
                value={targetDirectory}
                onChange={(e) => setTargetDirectory(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-700 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeResourceProvider}
                onChange={(e) => setIncludeResourceProvider(e.target.checked)}
              />
              <span>Dołącz MCP Resource (manifest)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includePromptTemplates}
                onChange={(e) => setIncludePromptTemplates(e.target.checked)}
              />
              <span>Dołącz MCP Prompt Template</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includePolicyGateComments}
                onChange={(e) => setIncludePolicyGateComments(e.target.checked)}
              />
              <span>Adnotacje Policy Gate</span>
            </label>
          </div>

          {/* Tools list editor */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Narzędzia wtyczki ({toolsDraft.length})
              </span>
              <button
                type="button"
                onClick={handleAddToolSpec}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Dodaj narzędzie
              </button>
            </div>

            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {toolsDraft.map((tool, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={tool.name}
                      onChange={(e) => handleUpdateToolField(idx, { name: e.target.value })}
                      aria-label={`Nazwa narzędzia #${idx + 1}`}
                      className="flex-1 px-2 py-1 text-xs font-mono font-semibold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    />
                    {toolsDraft.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveToolSpec(idx)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Usuń narzędzie"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={tool.description}
                    onChange={(e) => handleUpdateToolField(idx, { description: e.target.value })}
                    aria-label={`Opis narzędzia #${idx + 1}`}
                    className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tool.readOnlyHint}
                          onChange={(e) => handleUpdateToolField(idx, { readOnlyHint: e.target.checked })}
                        />
                        <span>readOnlyHint</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tool.destructiveHint}
                          onChange={(e) => handleUpdateToolField(idx, { destructiveHint: e.target.checked })}
                        />
                        <span>destructiveHint</span>
                      </label>
                    </div>
                    <span className="font-mono">
                      Parametry Zod: {tool.parameters.map((p) => `${p.name}:${p.type}`).join(', ') || 'brak'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </form>

        {/* Right: Generated Multi-File TypeScript Boilerplate Inspector */}
        <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Code2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Wygenerowane Pliki Projektu TypeScript ({scaffoldResult?.files.length ?? 0})</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                Katalog: workspace/{scaffoldResult?.targetDirectory ?? targetDirectory}
                {scaffoldResult?.materializedToWorkspace ? ' · [ZAPISANO NA DYSKU WORKSPACE]' : ''}
              </p>
            </div>

            {activeFile && (
              <button
                type="button"
                onClick={() => void handleCopy(activeFile.relativePath, activeFile.content)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedKey === activeFile.relativePath ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Skopiowano {activeFile.relativePath}
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Kopiuj {activeFile.relativePath}
                  </>
                )}
              </button>
            )}
          </div>

          {/* File tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17]">
            {(scaffoldResult?.files ?? []).map((f) => (
              <button
                key={f.relativePath}
                type="button"
                onClick={() => setSelectedFilePath(f.relativePath)}
                className={`px-3 py-1.5 text-xs font-mono rounded transition-colors cursor-pointer ${
                  selectedFilePath === f.relativePath
                    ? 'bg-white dark:bg-[#111827] text-blue-600 dark:text-blue-400 font-semibold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {f.relativePath} ({f.lineCount}L)
              </button>
            ))}
          </div>

          {activeFile ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>{activeFile.description}</span>
                <span className="font-mono">SHA-256: {activeFile.sha256.slice(0, 16)}</span>
              </div>
              <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed overflow-x-auto max-h-[540px] border border-slate-800">
                {activeFile.content}
              </pre>
            </div>
          ) : (
            <div className="p-6 text-xs text-slate-500 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Generowanie szablonu TypeScript…</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
