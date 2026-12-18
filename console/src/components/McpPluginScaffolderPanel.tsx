import { __t } from '../lib/i18n'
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
        setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wygenerowac-szkieletu-paeopy'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-szablonow-n2wla9'))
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
        title: __t('custom-team-tool-0-k2gjds', { 0: prev.length + 1 }),
        description: __t('wykonywanie-dedykowanej-operacji-domenowej-dla-57onqs'),
        readOnlyHint: true,
        destructiveHint: false,
        parameters: [
          {
            name: 'targetKey',
            type: 'string',
            required: true,
            description: __t('klucz-lub-sciezka-zasobu-docelowego-hymyx3'),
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
    setFeedback(__t('wygenerowano-ustandaryzowany-kod-typescript-dla-yedpyx', { 0: serverName, 1: toolsDraft.length }))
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
        __t('zapisano-0-plikow-szkieletu-typescript-qr2qr9', { 0: res.scaffold.materializedFilePaths.length, 1: res.scaffold.targetDirectory }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-plikow-ioz4wt'))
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
      <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-accent" />
              <h2 className="text-base font-semibold text-ink">
                {__t('mcp-plugin-scaffolder-generator-ustandaryzowaneg-6723s5')}</h2>
            </div>
            <p className="text-xs text-ink max-w-3xl">
              {__t('wybierz-szablon-architektury-serwera-mcp-clragg')}<code>src/index.ts</code>, <code>package.json</code>,{' '}
              <code>tsconfig.json</code>, <code>mcp-bridge-config.json</code>{__t('gotowy-do-zapisu-w-workspace-u3cbgp')}{' '}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleMaterializeToWorkspace()}
              disabled={materializing || generating}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent cursor-pointer"
            >
              <FolderGit2 className="w-3.5 h-3.5" />
              {materializing ? __t('zapisywanie-w-workspace-88ujzl') : __t('zapisz-pliki-projektu-w-workspace-0xghun')}
            </button>

            {scaffoldResult && onPrefillBridgeRegistration && (
              <button
                type="button"
                onClick={() => onPrefillBridgeRegistration(scaffoldResult.bridgeRegistrationDraft)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" />
                {__t('przekaz-do-rejestracji-w-mostku-heucav')}{' '}</button>
            )}
          </div>
        </div>

        {/* Template Selector Grid */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 pt-2 border-t border-line">
          {templates.map((tmpl) => {
            const isSelected = tmpl.id === selectedTemplateId
            return (
              <button
                key={tmpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tmpl)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-accent-soft/80 border-accent'
                    : 'bg-raised/70 border-line hover:border-line'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-micro font-mono uppercase px-1.5 py-0.5 rounded bg-raised text-ink">
                    {tmpl.transport}
                  </span>
                  <span className="text-micro font-mono text-muted-ink">
                    {__t('r130.mcpToolCount', { count: tmpl.defaultTools.length })}
                  </span>
                </div>
                <div className="text-xs font-semibold text-ink mt-1.5 line-clamp-1">
                  {tmpl.name}
                </div>
                <p className="text-xs text-muted-ink mt-1 line-clamp-2">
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
          className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink flex items-center justify-between gap-4"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* Main 2-Column Builder & Code Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Plugin Configuration & Tool Specifications */}
        <form
          onSubmit={handleGenerateFormSubmit}
          className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5" />
              <span>{__t('konfiguracja-serwera-i-narzedzi-mcp-q5ql7u')}</span>
            </h3>
            <button
              type="submit"
              disabled={generating || loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generating ? __t('generowanie-sahwdx') : __t('odswiez-kod-ts-5wtb61')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="scaffolder-server-name"
                className="block text-xs font-medium text-ink mb-1"
              >
                {__t('nazwa-serwera-mcp-slug-brqp8l')}</label>
              <input aria-label={__t('nazwa-serwera-mcp-slug-brqp8l')}
                id="scaffolder-server-name"
                type="text"
                value={serverName}
                onChange={(e) => {
                  const val = e.target.value
                  setServerName(val)
                  setTargetDirectory(`mcp-plugins/${val.trim() || 'custom-mcp'}`)
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-line bg-surface"
              />
            </div>

            <div>
              <label
                htmlFor="scaffolder-package-name"
                className="block text-xs font-medium text-ink mb-1"
              >
                {__t('pakiet-npm-v568b6')}</label>
              <input aria-label={__t('pakiet-npm-v568b6')}
                id="scaffolder-package-name"
                type="text"
                value={packageName}
                onChange={(e) => setPackageName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-line bg-surface"
              />
            </div>

            <div>
              <label
                htmlFor="scaffolder-transport"
                className="block text-xs font-medium text-ink mb-1"
              >
                {__t('transport-mcp-mpuhdu')}</label>
              <select
                id="scaffolder-transport"
                value={transport}
                onChange={(e) => setTransport(e.target.value as 'stdio' | 'streamable-http')}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-line bg-surface"
              >
                <option value="stdio">stdio (StdioServerTransport)</option>
                <option value="streamable-http">streamable-http (Express + HTTP)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="scaffolder-target-dir"
                className="block text-xs font-medium text-ink mb-1"
              >
                {__t('katalog-docelowy-w-workspace-8txj00')}</label>
              <input aria-label={__t('katalog-docelowy-w-workspace-8txj00')}
                id="scaffolder-target-dir"
                type="text"
                value={targetDirectory}
                onChange={(e) => setTargetDirectory(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-line bg-surface"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-ink">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeResourceProvider}
                onChange={(e) => setIncludeResourceProvider(e.target.checked)}
              />
              <span>{__t('dolacz-mcp-resource-manifest-eiwvqc')}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includePromptTemplates}
                onChange={(e) => setIncludePromptTemplates(e.target.checked)}
              />
              <span>{__t('dolacz-mcp-prompt-template-pns3go')}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includePolicyGateComments}
                onChange={(e) => setIncludePolicyGateComments(e.target.checked)}
              />
              <span>{__t('adnotacje-policy-gate-30p94l')}</span>
            </label>
          </div>

          {/* Tools list editor */}
          <div className="space-y-2.5 pt-2 border-t border-line">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink">
                {__t('narzedzia-wtyczki-ia31ws')}{toolsDraft.length})
              </span>
              <button
                type="button"
                onClick={handleAddToolSpec}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-line hover:bg-raised cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                {__t('dodaj-narzedzie-h0wq17')}{' '}</button>
            </div>

            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {toolsDraft.map((tool, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-raised border border-line space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={tool.name}
                      onChange={(e) => handleUpdateToolField(idx, { name: e.target.value })}
                      aria-label={__t('nazwa-narzedzia-0-8f1hyn', { 0: idx + 1 })}
                      className="flex-1 px-2 py-1 text-xs font-mono font-semibold rounded border border-line bg-surface"
                    />
                    {toolsDraft.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveToolSpec(idx)}
                        className="p-1 text-muted-ink hover:text-danger cursor-pointer"
                        title={__t('usun-narzedzie-dqr8po')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={tool.description}
                    onChange={(e) => handleUpdateToolField(idx, { description: e.target.value })}
                    aria-label={__t('opis-narzedzia-0-7b54fj', { 0: idx + 1 })}
                    className="w-full px-2 py-1 text-xs rounded border border-line bg-surface"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink">
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input aria-label={__t('opis-narzedzia-0-7b54fj')}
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
                      {__t('parametry-zod-5w0983')}{' '}{tool.parameters.map((p) => `${p.name}:${p.type}`).join(', ') || __t('brak-vgti7p')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </form>

        {/* Right: Generated Multi-File TypeScript Boilerplate Inspector */}
        <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                <Code2 className="w-4 h-4 text-accent" />
                <span>{__t('wygenerowane-pliki-projektu-typescript-vwq7nq')}{scaffoldResult?.files.length ?? 0})</span>
              </h3>
              <p className="text-xs text-muted-ink mt-0.5 font-mono">
                {__t('katalog-workspace-s7c2to')}{scaffoldResult?.targetDirectory ?? targetDirectory}
                {scaffoldResult?.materializedToWorkspace ? __t('zapisano-na-dysku-workspace-y9707f') : ''}
              </p>
            </div>

            {activeFile && (
              <button
                type="button"
                onClick={() => void handleCopy(activeFile.relativePath, activeFile.content)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
              >
                {copiedKey === activeFile.relativePath ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-ok" />
                    {__t('skopiowano-qkqmur')}{' '}{activeFile.relativePath}
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    {__t('kopiuj-wvoq9f')}{' '}{activeFile.relativePath}
                  </>
                )}
              </button>
            )}
          </div>

          {/* File tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-md bg-raised">
            {(scaffoldResult?.files ?? []).map((f) => (
              <button
                key={f.relativePath}
                type="button"
                onClick={() => setSelectedFilePath(f.relativePath)}
                className={`px-3 py-1.5 text-xs font-mono rounded transition-colors cursor-pointer ${
                  selectedFilePath === f.relativePath
                    ? 'bg-surface text-accent font-semibold shadow-xs'
                    : 'text-ink hover:text-ink'
                }`}
              >
                {f.relativePath} ({f.lineCount}L)
              </button>
            ))}
          </div>

          {activeFile ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink">
                <span>{activeFile.description}</span>
                <span className="font-mono">SHA-256: {activeFile.sha256.slice(0, 16)}</span>
              </div>
              <pre tabIndex={0} className="p-4 rounded-lg bg-raised text-ink font-mono text-xs leading-relaxed overflow-x-auto max-h-[540px] border border-line-strong">
                {activeFile.content}
              </pre>
            </div>
          ) : (
            <div className="p-6 text-xs text-muted-ink flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>{__t('generowanie-szablonu-typescript-53g82m')}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
