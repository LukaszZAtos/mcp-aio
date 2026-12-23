import { Activity, Check, Coins, Lock, RefreshCw, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  approvalsTasksHtml as renderApprovalsTasksHtml,
  memoryExplorerHtml as renderMemoryExplorerHtml,
  oobApprovalsHtml as renderOobApprovalsHtml,
  testInspectorHtml as renderTestInspectorHtml,
  tokenBudgetHtml as renderTokenBudgetHtml,
} from '../../agent-env-mcp-server/src/mcp-apps/views'
import { apiRequest, formatTimestamp } from '../lib/api'
import { ListState, safeErrorMessage } from '../components/ListState'
import {
  parseAgentBudgets,
  parseApprovals,
  type AgentApproval,
  type AgentApprovals,
  type AgentBudgets,
} from '../lib/agent-panel'
import { __t, formatNumber } from '../lib/i18n'
import type { NavSection } from '../types'

interface McpAppsPreviewViewProps {
  refreshSignal: number
  isAdmin: boolean
  onNavigate?: (section: NavSection) => void
}

const headerButton =
  'inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
const primaryButton =
  'inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50'
const sectionClass = 'min-w-0 space-y-3 rounded-lg border border-line bg-surface p-4'
const tableWrapClass =
  'overflow-x-auto rounded-md border border-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

const RESOURCES = [
  { tool: 'mcp_apps_status', uri: 'ui://mcp-aio/server-status' },
  { tool: 'mcp_apps_diff', uri: 'ui://mcp-aio/diff' },
  { tool: 'mcp_apps_budget', uri: 'ui://mcp-aio/budget' },
  { tool: 'mcp_apps_budget', uri: 'ui://mcp-aio/token-budget' },
  { tool: 'mcp_apps_status', uri: 'ui://mcp-aio/oob-approvals' },
  { tool: 'task_list', uri: 'ui://mcp-aio/approvals-tasks' },
  { tool: 'knowledge_context', uri: 'ui://mcp-aio/memory-explorer' },
  { tool: 'memory_list', uri: 'ui://mcp-aio/memory-explorer' },
  { tool: 'skill_list', uri: 'ui://mcp-aio/memory-explorer' },
  { tool: 'knowledge_vault_list', uri: 'ui://mcp-aio/memory-explorer' },
  { tool: 'rag_collections', uri: 'ui://mcp-aio/memory-explorer' },
  { tool: 'test_failures', uri: 'ui://mcp-aio/test-inspector' },
  { tool: 'sandbox_list', uri: 'ui://mcp-aio/test-inspector' },
  { tool: 'code_health', uri: 'ui://mcp-aio/code-health' },
  { tool: 'secret_scan', uri: 'ui://mcp-aio/security-scan' },
] as const

function withPreviewFlag(html: string): string {
  return html.replace('</head>', '<script>window.__mcpAppsPreview = true;</script></head>')
}

function previewHtml(html: string): string {
  return withPreviewFlag(html)
}

const TOKEN_PREVIEW_HTML = previewHtml(renderTokenBudgetHtml())
const OOB_PREVIEW_HTML = previewHtml(renderOobApprovalsHtml())
const APPROVALS_TASKS_PREVIEW_HTML = previewHtml(renderApprovalsTasksHtml())
const MEMORY_EXPLORER_PREVIEW_HTML = previewHtml(renderMemoryExplorerHtml())
const TEST_INSPECTOR_PREVIEW_HTML = previewHtml(renderTestInspectorHtml())

interface TasksApiResponse {
  items?: Array<Record<string, unknown>>
  counts?: Record<string, unknown>
}

interface MemoryApiResponse {
  items?: Array<Record<string, unknown>>
}

interface SkillsApiResponse {
  skills?: Array<Record<string, unknown>>
}

interface VaultApiResponse {
  entries?: Array<Record<string, unknown>>
}

interface RagApiResponse {
  collections?: Array<Record<string, unknown>>
}

interface SandboxesApiResponse {
  sandboxes?: Array<Record<string, unknown>>
  executions?: Array<Record<string, unknown>>
}

const SAMPLE_TEST_RUN = {
  runId: 'sample-test-run',
  at: '2026-12-18T10:00:00.000Z',
  ok: false,
  failureCount: 2,
  runner: 'node:test',
  exitCode: 1,
  durationMs: 1840,
  summary: { total: 42, passed: 40, failed: 2, skipped: 0 },
  failures: [
    { test: 'view-safe-fields', suite: 'mcp-apps', file: 'console/tests/mcp-apps.test.ts', line: 41, status: 'failed' },
    { test: 'view-readonly-mode', suite: 'mcp-apps', file: 'console/tests/mcp-apps.test.ts', line: 96, status: 'failed' },
  ],
}

export function McpAppsPreviewView({ refreshSignal, isAdmin, onNavigate }: McpAppsPreviewViewProps) {
  const [budgets, setBudgets] = useState<AgentBudgets | null>(null)
  const [approvals, setApprovals] = useState<AgentApprovals | null>(null)
  const [tasksPreview, setTasksPreview] = useState<Record<string, unknown> | null>(null)
  const [memoryPreview, setMemoryPreview] = useState<Record<string, unknown> | null>(null)
  const [inspectorPreview, setInspectorPreview] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [previewVersion, setPreviewVersion] = useState(0)

  const tokenFrameRef = useRef<HTMLIFrameElement | null>(null)
  const oobFrameRef = useRef<HTMLIFrameElement | null>(null)
  const approvalsTasksFrameRef = useRef<HTMLIFrameElement | null>(null)
  const memoryFrameRef = useRef<HTMLIFrameElement | null>(null)
  const inspectorFrameRef = useRef<HTMLIFrameElement | null>(null)
  const loadedRef = useRef(false)

  const loadData = useCallback(async () => {
    if (!isAdmin) return
    if (!loadedRef.current) setLoading(true)
    setLoadError(null)
    try {
      const [budgetsRaw, oobRaw, tasksRaw, memoryRaw, skillsRaw, vaultRaw, ragRaw, sandboxesRaw] = await Promise.all([
        apiRequest<unknown>('/api/token-budgets'),
        apiRequest<unknown>('/api/consents/oob?all=1'),
        apiRequest<unknown>('/api/tasks'),
        apiRequest<unknown>('/api/memory'),
        apiRequest<unknown>('/api/skills'),
        apiRequest<unknown>('/api/knowledge-vault'),
        apiRequest<unknown>('/api/rag'),
        apiRequest<unknown>('/api/sandboxes'),
      ])
      const parsedBudgets = parseAgentBudgets(budgetsRaw)
      const parsedApprovals = parseApprovals(oobRaw)
      setBudgets(parsedBudgets)
      setApprovals(parsedApprovals)
      const now = new Date().toISOString()
      const tasksApi = (tasksRaw ?? {}) as TasksApiResponse
      const pendingApprovals = parsedApprovals.items.filter((item) => item.status === 'pending')
      setTasksPreview({
        generatedAt: now,
        counts: tasksApi.counts ?? {},
        tasks: (tasksApi.items ?? []).map((task) => ({
          id: task.id,
          title: task.title,
          status: task.status,
        })),
        approvals: {
          enabled: parsedApprovals.enabled,
          restricted: false,
          statusCounts: null,
          items: pendingApprovals.map((item) => ({
            id: item.id,
            tool: item.tool,
            action: item.action,
            status: item.status,
            tokenId: item.tokenId,
            createdAt: item.createdAt,
            expiresAt: item.expiresAt,
          })),
        },
      })
      const memoryApi = (memoryRaw ?? {}) as MemoryApiResponse
      const skillsApi = (skillsRaw ?? {}) as SkillsApiResponse
      const vaultApi = (vaultRaw ?? {}) as VaultApiResponse
      const ragApi = (ragRaw ?? {}) as RagApiResponse
      setMemoryPreview({
        generatedAt: now,
        items: (memoryApi.items ?? []).map((item) => ({
          key: item.key,
          tags: item.tags,
          updatedAt: item.updatedAt,
        })),
        skills: (skillsApi.skills ?? []).map((skill) => ({
          name: skill.name,
          slug: skill.slug,
          latestVersion: skill.latestVersion,
          description: skill.description,
        })),
        entries: (vaultApi.entries ?? []).map((entry) => ({
          slug: entry.slug,
          title: entry.title,
          category: entry.category,
          tags: entry.tags,
          latestVersion: entry.latestVersion,
          updatedAt: entry.updatedAt,
        })),
        collections: (ragApi.collections ?? []).map((collection) => ({
          name: collection.name,
          documentsCount: collection.documentsCount,
          chunksCount: collection.chunksCount,
        })),
      })
      const sandboxesApi = (sandboxesRaw ?? {}) as SandboxesApiResponse
      setInspectorPreview({
        generatedAt: now,
        ...SAMPLE_TEST_RUN,
        sandboxes: (sandboxesApi.sandboxes ?? []).map((sandbox) => ({
          id: sandbox.id,
          name: sandbox.name,
          profile: sandbox.profile,
          createdAt: sandbox.createdAt,
        })),
        executions: (sandboxesApi.executions ?? []).map((execution) => ({
          id: execution.id,
          sandboxId: execution.sandboxId,
          status: execution.status,
          exitCode: execution.exitCode,
          durationMs: execution.durationMs,
          createdAt: execution.createdAt,
        })),
      })
      loadedRef.current = true
      setPreviewVersion((value) => value + 1)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : __t('mcpApps.loadingError'))
    } finally {
      setLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false)
      return
    }
    void loadData()
  }, [isAdmin, loadData, refreshSignal])

  const pendingApprovals = useMemo(
    () => (approvals?.items ?? []).filter((item) => item.status === 'pending'),
    [approvals],
  )

  const tokenPayload = useMemo(() => {
    if (!budgets) return null
    return {
      generatedAt: new Date().toISOString(),
      tokenBudgets: {
        restricted: false,
        defaultMode: budgets.defaultMode ?? 'report',
        defaultWarningPct: budgets.defaultWarningPct ?? 80,
        items: budgets.items.map((row) => ({
          tokenId: row.tokenId,
          label: row.label,
          role: row.role,
          active: row.active,
          configured: row.configured,
          budget: row.budget,
          snapshot: row.snapshot,
          forecast: row.forecast,
        })),
      },
    }
  }, [budgets])

  const oobPayload = useMemo(() => {
    if (!approvals) return null
    return {
      generatedAt: new Date().toISOString(),
      approvals: {
        enabled: approvals.enabled,
        restricted: false,
        statusCounts: null,
        items: pendingApprovals.map((item) => ({
          id: item.id,
          tool: item.tool,
          action: item.action,
          status: item.status,
          tokenId: item.tokenId,
          createdAt: item.createdAt,
          expiresAt: item.expiresAt,
        })),
      },
    }
  }, [approvals, pendingApprovals])

  const tokenPayloadRef = useRef(tokenPayload)
  tokenPayloadRef.current = tokenPayload
  const oobPayloadRef = useRef(oobPayload)
  oobPayloadRef.current = oobPayload
  const tasksPayloadRef = useRef(tasksPreview)
  tasksPayloadRef.current = tasksPreview
  const memoryPayloadRef = useRef(memoryPreview)
  memoryPayloadRef.current = memoryPreview
  const inspectorPayloadRef = useRef(inspectorPreview)
  inspectorPayloadRef.current = inspectorPreview

  async function handleRefresh() {
    setActionError(null)
    await loadData()
  }

  async function handleDecideApproval(id: string, decision: 'approved' | 'rejected') {
    setActionError(null)
    setFeedback(null)
    setBusyAction(`oob:${id}:${decision}`)
    try {
      await apiRequest(`/api/consents/oob/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        body: { decision },
      })
      setFeedback(
        decision === 'approved' ? __t('agentPanel.oob.decidedApproved') : __t('agentPanel.oob.decidedRejected'),
      )
      await loadData()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : __t('agentPanel.oob.decisionFailed'))
    } finally {
      setBusyAction(null)
    }
  }

  if (!isAdmin) {
    return (
      <div className="min-w-0 space-y-4">
        <h2 className="text-lead uppercase tracking-wide text-ink">{__t('mcpApps.title')}</h2>
        <section className={sectionClass} aria-labelledby="mcp-apps-admin-only">
          <h3 id="mcp-apps-admin-only" className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Lock className="h-4 w-4 text-accent" aria-hidden="true" />
            {__t('agentPanel.adminOnlyTitle')}
          </h3>
          <p className="mt-2 text-sm text-ink">{__t('agentPanel.adminOnlyBody')}</p>
        </section>
      </div>
    )
  }

  const tokenBudgetSummary = budgets
    ? budgets.items.filter((row) => row.configured && row.snapshot)
    : []

  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lead uppercase tracking-wide text-ink">{__t('mcpApps.title')}</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-ink">{__t('mcpApps.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={headerButton} onClick={() => void handleRefresh()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {__t('agentPanel.refresh')}
          </button>
          {onNavigate && (
            <>
              <button type="button" className={headerButton} onClick={() => onNavigate('agent-panel')}>
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {__t('mcpApps.openAgentPanel')}
              </button>
              <button type="button" className={headerButton} onClick={() => onNavigate('costs')}>
                <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                {__t('agentPanel.openCosts')}
              </button>
            </>
          )}
        </div>
      </header>

      <div
        role="status"
        aria-live="polite"
        className={feedback ? 'rounded-md border border-ok/60 bg-ok/20 px-3 py-2 text-sm text-ink' : 'sr-only'}
      >
        {feedback ?? ''}
      </div>

      {loadError && (
        <ListState
          kind="error"
          message={safeErrorMessage(loadError, __t('r352.error.none'))}
          onAction={() => void handleRefresh()}
        />
      )}
      {actionError && (
        <ListState
          kind="error"
          message={safeErrorMessage(actionError, __t('r352.error.none'))}
          onAction={() => void handleRefresh()}
        />
      )}

      <section
        className="min-w-0 space-y-2 rounded-lg border border-line bg-surface p-4"
        aria-labelledby="mcp-apps-scope-heading"
      >
        <h3 id="mcp-apps-scope-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
          <ShieldAlert className="h-4 w-4 text-accent" aria-hidden="true" />
          {__t('mcpApps.scopeTitle')}
        </h3>
        <p className="max-w-4xl text-sm text-muted-ink">{__t('mcpApps.scopeBody')}</p>
      </section>

      {loading && !budgets ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-24 animate-pulse rounded-lg border border-line bg-surface" />
          <div className="h-80 animate-pulse rounded-lg border border-line bg-surface" />
          <div className="h-80 animate-pulse rounded-lg border border-line bg-surface" />
        </div>
      ) : (
        <>
          <section className={sectionClass} aria-labelledby="mcp-apps-token-heading">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 id="mcp-apps-token-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Coins className="h-4 w-4 text-accent" aria-hidden="true" />
                  {__t('mcpApps.tokenTitle')}
                </h3>
                <p className="mt-1 max-w-4xl text-xs text-muted-ink">{__t('mcpApps.tokenHint')}</p>
              </div>
              <span className="inline-flex items-center rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-semibold text-ink">
                {formatNumber(tokenBudgetSummary.length)}
              </span>
            </div>
            {tokenBudgetSummary.length === 0 && (
              <p className="text-sm text-muted-ink">{__t('mcpApps.noBudgets')}</p>
            )}
            <div className="min-w-0 overflow-hidden rounded-md border border-line bg-void">
              <iframe
                key={`token-${previewVersion}`}
                ref={tokenFrameRef}
                title={__t('mcpApps.tokenFrameTitle')}
                srcDoc={TOKEN_PREVIEW_HTML}
                sandbox="allow-scripts"
                className="block h-[560px] w-full border-0"
                onLoad={() => {
                  const payload = tokenPayloadRef.current
                  if (!payload) return
                  tokenFrameRef.current?.contentWindow?.postMessage(
                    { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: payload } },
                    '*',
                  )
                }}
              />
            </div>
          </section>

          <section className={sectionClass} aria-labelledby="mcp-apps-oob-heading">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 id="mcp-apps-oob-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Activity className="h-4 w-4 text-accent" aria-hidden="true" />
                  {__t('mcpApps.oobTitle')}
                </h3>
                <p className="mt-1 max-w-4xl text-xs text-muted-ink">{__t('mcpApps.oobHint')}</p>
              </div>
              <span className="inline-flex items-center rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-semibold text-ink">
                {formatNumber(pendingApprovals.length)}
              </span>
            </div>
            <div className="min-w-0 overflow-hidden rounded-md border border-line bg-void">
              <iframe
                key={`oob-${previewVersion}`}
                ref={oobFrameRef}
                title={__t('mcpApps.oobFrameTitle')}
                srcDoc={OOB_PREVIEW_HTML}
                sandbox="allow-scripts"
                className="block h-[480px] w-full border-0"
                onLoad={() => {
                  const payload = oobPayloadRef.current
                  if (!payload) return
                  oobFrameRef.current?.contentWindow?.postMessage(
                    { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: payload } },
                    '*',
                  )
                }}
              />
            </div>
            <p className="text-xs text-muted-ink">{__t('mcpApps.previewNote')}</p>

            {!approvals ? null : !approvals.enabled ? (
              <p className="text-sm text-ink">{__t('agentPanel.oob.disabled')}</p>
            ) : pendingApprovals.length === 0 ? (
              <ListState
                kind="empty"
                message={__t('mcpApps.oob.empty')}
                actionLabel={__t('r352.action.refresh')}
                onAction={() => void handleRefresh()}
              />
            ) : (
              <div className={tableWrapClass} tabIndex={0} aria-label={__t('mcpApps.oobTitle')}>
                <table className="w-full min-w-[40rem] text-left text-xs">
                  <thead className="border-b border-line text-muted-ink">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {__t('agentPanel.oob.action')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {__t('agentPanel.oob.tool')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {__t('mcpApps.tokenCol')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {__t('agentPanel.oob.expires')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {__t('agentPanel.oob.actions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pendingApprovals.map((item: AgentApproval) => (
                      <tr key={item.id}>
                        <td className="break-all px-3 py-2 align-top text-ink">{item.action ?? item.tool}</td>
                        <td className="break-all px-3 py-2 align-top">
                          <code className="rounded border border-line bg-raised px-1.5 py-0.5 text-micro text-ink">
                            {item.tool}
                          </code>
                        </td>
                        <td className="break-all px-3 py-2 align-top text-ink">{item.tokenId ?? '—'}</td>
                        <td className="px-3 py-2 align-top text-ink">
                          {item.expiresAt ? formatTimestamp(item.expiresAt) : '—'}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-ok/60 bg-ok/20 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-ok/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                              disabled={busyAction !== null}
                              aria-label={__t('agentPanel.oob.approveAria', { action: item.action ?? item.tool })}
                              onClick={() => void handleDecideApproval(item.id, 'approved')}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              {__t('agentPanel.oob.approve')}
                            </button>
                            <button
                              type="button"
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-danger/70 bg-danger/20 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-danger/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                              disabled={busyAction !== null}
                              aria-label={__t('agentPanel.oob.rejectAria', { action: item.action ?? item.tool })}
                              onClick={() => void handleDecideApproval(item.id, 'rejected')}
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              {__t('agentPanel.oob.reject')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={sectionClass} aria-labelledby="mcp-apps-approvals-tasks-heading">
            <h3 id="mcp-apps-approvals-tasks-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
              <ShieldAlert className="h-4 w-4 text-accent" aria-hidden="true" />
              {__t('mcpApps.approvalsTasksTitle')}
            </h3>
            <p className="mt-1 max-w-4xl text-xs text-muted-ink">{__t('mcpApps.approvalsTasksHint')}</p>
            <div className="min-w-0 overflow-hidden rounded-md border border-line bg-void">
              <iframe
                key={`approvals-tasks-${previewVersion}`}
                ref={approvalsTasksFrameRef}
                title={__t('mcpApps.approvalsTasksFrameTitle')}
                srcDoc={APPROVALS_TASKS_PREVIEW_HTML}
                sandbox="allow-scripts"
                className="block h-[560px] w-full border-0"
                onLoad={() => {
                  const payload = tasksPayloadRef.current
                  if (!payload) return
                  approvalsTasksFrameRef.current?.contentWindow?.postMessage(
                    { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: payload } },
                    '*',
                  )
                }}
              />
            </div>
          </section>

          <section className={sectionClass} aria-labelledby="mcp-apps-memory-heading">
            <h3 id="mcp-apps-memory-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Activity className="h-4 w-4 text-accent" aria-hidden="true" />
              {__t('mcpApps.memoryExplorerTitle')}
            </h3>
            <p className="mt-1 max-w-4xl text-xs text-muted-ink">{__t('mcpApps.memoryExplorerHint')}</p>
            <div className="min-w-0 overflow-hidden rounded-md border border-line bg-void">
              <iframe
                key={`memory-${previewVersion}`}
                ref={memoryFrameRef}
                title={__t('mcpApps.memoryExplorerFrameTitle')}
                srcDoc={MEMORY_EXPLORER_PREVIEW_HTML}
                sandbox="allow-scripts"
                className="block h-[720px] w-full border-0"
                onLoad={() => {
                  const payload = memoryPayloadRef.current
                  if (!payload) return
                  memoryFrameRef.current?.contentWindow?.postMessage(
                    { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: payload } },
                    '*',
                  )
                }}
              />
            </div>
          </section>

          <section className={sectionClass} aria-labelledby="mcp-apps-inspector-heading">
            <h3 id="mcp-apps-inspector-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Activity className="h-4 w-4 text-accent" aria-hidden="true" />
              {__t('mcpApps.testInspectorTitle')}
            </h3>
            <p className="mt-1 max-w-4xl text-xs text-muted-ink">{__t('mcpApps.testInspectorHint')}</p>
            <div className="min-w-0 overflow-hidden rounded-md border border-line bg-void">
              <iframe
                key={`inspector-${previewVersion}`}
                ref={inspectorFrameRef}
                title={__t('mcpApps.testInspectorFrameTitle')}
                srcDoc={TEST_INSPECTOR_PREVIEW_HTML}
                sandbox="allow-scripts"
                className="block h-[720px] w-full border-0"
                onLoad={() => {
                  const payload = inspectorPayloadRef.current
                  if (!payload) return
                  inspectorFrameRef.current?.contentWindow?.postMessage(
                    { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: payload } },
                    '*',
                  )
                }}
              />
            </div>
          </section>

          <section className={sectionClass} aria-labelledby="mcp-apps-resources-heading">
            <h3 id="mcp-apps-resources-heading" className="text-sm font-semibold text-ink">
              {__t('mcpApps.resourcesTitle')}
            </h3>
            <p className="max-w-4xl text-xs text-muted-ink">{__t('mcpApps.resourcesHint')}</p>
            <div className={tableWrapClass} tabIndex={0} aria-label={__t('mcpApps.resourcesTitle')}>
              <table className="w-full min-w-[34rem] text-left text-xs">
                <thead className="border-b border-line text-muted-ink">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      {__t('mcpApps.toolCol')}
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      {__t('mcpApps.uriCol')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {RESOURCES.map((resource) => (
                    <tr key={resource.uri}>
                      <td className="px-3 py-2 align-top">
                        <code className="rounded border border-line bg-raised px-1.5 py-0.5 text-micro text-ink">
                          {resource.tool}
                        </code>
                      </td>
                      <td className="break-all px-3 py-2 align-top text-ink">{resource.uri}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
