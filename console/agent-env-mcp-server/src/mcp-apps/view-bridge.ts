/**
 * Host-side bridge for one rendered MCP Apps view.
 *
 * The MCP Apps specification (2026-01-26) makes the host responsible for two
 * checks that ext-apps' AppBridge does not perform by itself:
 *
 * - a view `tools/call` must name a tool whose `_meta.ui.visibility` includes
 *   `"app"` (absent visibility defaults to `["model", "app"]`; explicit
 *   `["model"]`, `[]` or a malformed value fails closed) — GHSA-6977-jcvm-w66h;
 * - host-mediated methods are usable only when the host advertised the matching
 *   `hostCapabilities` entry in its `ui/initialize` result (`downloadFile`,
 *   `openLinks`, `viewState`).
 *
 * A `ui/download-file` approval is bound to the current view generation. A
 * view navigation (`navigateView`) starts a new generation, aborts pending
 * approval prompts and clears earlier grants, so an approval that arrives
 * after the view left cannot download anything — the same failure mode as
 * GHSA-pm8r-w6jq-59hg.
 *
 * The bridge has no network, filesystem or DOM access. The caller supplies the
 * server tool list, the host capabilities, and the functions that forward an
 * allowed call to the server or to the host.
 */
import { mcpAppsToolVisibility } from './spec.js'

export const VIEW_TOOL_NOT_VISIBLE_CODE = 'VIEW_TOOL_NOT_VISIBLE'
export const VIEW_TOOL_NOT_VISIBLE_MESSAGE = 'This tool is not available to an MCP Apps view.'
export const HOST_CAPABILITY_MISSING_CODE = 'HOST_CAPABILITY_MISSING'
export const HOST_CAPABILITY_MISSING_MESSAGE = 'The host did not advertise this capability.'
export const DOWNLOAD_CONSENT_REQUIRED_CODE = 'DOWNLOAD_CONSENT_REQUIRED'
export const DOWNLOAD_CONSENT_DENIED_CODE = 'DOWNLOAD_CONSENT_DENIED'
export const DOWNLOAD_CONSENT_EXPIRED_CODE = 'DOWNLOAD_CONSENT_EXPIRED'
export const DOWNLOAD_CONSENT_MESSAGE = 'The view approval is not valid for this view.'

/** Host-mediated request methods and the host capability that permits each. */
export const VIEW_HOST_METHOD_CAPABILITY: Readonly<Record<string, string>> = {
  'ui/download-file': 'downloadFile',
  'ui/open-link': 'openLinks',
  'ui/set-view-state': 'viewState',
}

export type ViewHostMethod = keyof typeof VIEW_HOST_METHOD_CAPABILITY

export class ViewBridgeError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ViewBridgeError'
    this.code = code
  }
}

export interface DownloadConfirmationContext {
  /** View generation that asked for the download. */
  generation: number
  /** Aborted when the view navigates or the bridge is disposed. */
  signal: AbortSignal
}

export interface McpAppsViewBridgeOptions {
  /** Fresh tool entries from the server's app-context `tools/list`. */
  tools: readonly unknown[] | (() => readonly unknown[] | Promise<readonly unknown[]>)
  /** `hostCapabilities` advertised by this host in its `ui/initialize` result. */
  hostCapabilities?: unknown
  /** Forwards an allowed view `tools/call` to the server. */
  callTool: (name: string, args: Record<string, unknown>) => Promise<unknown>
  /** Forwards an allowed host-mediated method to the host implementation. */
  requestHost?: (method: string, params: Record<string, unknown>) => Promise<unknown>
  /**
   * Optional host confirmation UI for `ui/download-file`. The bridge calls it
   * only after the capability check and passes an abort signal that fires on
   * navigation. Returning false declines the download.
   */
  confirmDownloadFile?: (
    params: Record<string, unknown>,
    context: DownloadConfirmationContext,
  ) => Promise<boolean> | boolean
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function capabilityAdvertised(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false
}

/**
 * Bridge for one view instance. Create a new bridge when a new view document
 * loads; call `navigateView()` whenever the existing frame starts navigating
 * or is replaced so stale approvals cannot outlive it.
 */
export class McpAppsViewBridge {
  private generation = 0
  private disposed = false
  private toolsSource: McpAppsViewBridgeOptions['tools']
  private toolsCache: readonly unknown[] | null
  private hostCapabilities: Record<string, unknown>
  private readonly callToolImpl: McpAppsViewBridgeOptions['callTool']
  private readonly requestHostImpl: McpAppsViewBridgeOptions['requestHost']
  private readonly confirmDownloadFile: McpAppsViewBridgeOptions['confirmDownloadFile']
  private readonly pendingDownloads = new Set<AbortController>()
  private readonly downloadGrants = new Map<string, number>()
  private nextGrant = 1

  constructor(options: McpAppsViewBridgeOptions) {
    this.toolsSource = options.tools
    this.toolsCache = Array.isArray(options.tools) ? options.tools : null
    this.hostCapabilities = recordOf(options.hostCapabilities) ?? {}
    this.callToolImpl = options.callTool
    this.requestHostImpl = options.requestHost
    this.confirmDownloadFile = options.confirmDownloadFile
  }

  /** Current view generation; changes on every navigation. */
  get viewGeneration(): number {
    return this.generation
  }

  get isDisposed(): boolean {
    return this.disposed
  }

  setTools(tools: McpAppsViewBridgeOptions['tools']): void {
    this.toolsSource = tools
    this.toolsCache = Array.isArray(tools) ? tools : null
  }

  setHostCapabilities(hostCapabilities: unknown): void {
    this.hostCapabilities = recordOf(hostCapabilities) ?? {}
  }

  hasHostCapability(name: string): boolean {
    return capabilityAdvertised(this.hostCapabilities[name])
  }

  /**
   * Marks the view as navigating away. Every approval and consent issued for
   * the previous view generation stops being valid, and in-flight confirmation
   * prompts are aborted.
   */
  navigateView(): void {
    this.generation += 1
    for (const controller of this.pendingDownloads) controller.abort()
    this.pendingDownloads.clear()
    this.downloadGrants.clear()
  }

  /** Releases the bridge with the same effect as navigation. */
  dispose(): void {
    if (this.disposed) return
    this.navigateView()
    this.disposed = true
  }

  /**
   * Records a host user approval for `ui/download-file` in the current view
   * generation. The returned token is accepted only until the next navigation
   * and only once.
   */
  grantDownloadFile(): string {
    const token = `dlg_${this.generation}_${this.nextGrant++}`
    this.downloadGrants.set(token, this.generation)
    return token
  }

  private async currentTools(): Promise<readonly unknown[]> {
    if (this.toolsCache) return this.toolsCache
    const source = this.toolsSource
    const resolved = typeof source === 'function' ? await source() : source
    this.toolsCache = Array.isArray(resolved) ? resolved : []
    return this.toolsCache
  }

  private async findTool(name: string): Promise<unknown> {
    for (const tool of await this.currentTools()) {
      const record = recordOf(tool)
      if (record && record.name === name) return tool
    }
    return undefined
  }

  /**
   * View `tools/call` path. Unknown tools and tools whose visibility does not
   * include `"app"` get the same refusal and never reach the server.
   */
  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const tool = await this.findTool(name)
    if (!tool || !mcpAppsToolVisibility(tool).appVisible) {
      throw new ViewBridgeError(VIEW_TOOL_NOT_VISIBLE_CODE, VIEW_TOOL_NOT_VISIBLE_MESSAGE)
    }
    return this.callToolImpl(name, args)
  }

  private async approveDownload(params: Record<string, unknown>): Promise<void> {
    const token = typeof params.consentToken === 'string' ? params.consentToken : null
    if (token !== null) {
      const grantedGeneration = this.downloadGrants.get(token)
      this.downloadGrants.delete(token)
      if (grantedGeneration === undefined || grantedGeneration !== this.generation) {
        throw new ViewBridgeError(DOWNLOAD_CONSENT_EXPIRED_CODE, DOWNLOAD_CONSENT_MESSAGE)
      }
      return
    }
    if (!this.confirmDownloadFile) {
      throw new ViewBridgeError(DOWNLOAD_CONSENT_REQUIRED_CODE, DOWNLOAD_CONSENT_MESSAGE)
    }
    const capturedGeneration = this.generation
    const controller = new AbortController()
    this.pendingDownloads.add(controller)
    let approved = false
    try {
      approved = await this.confirmDownloadFile(params, {
        generation: capturedGeneration,
        signal: controller.signal,
      })
    } finally {
      this.pendingDownloads.delete(controller)
    }
    // Check liveness after the prompt resolves and before anything downloads.
    if (this.generation !== capturedGeneration || controller.signal.aborted) {
      throw new ViewBridgeError(DOWNLOAD_CONSENT_EXPIRED_CODE, DOWNLOAD_CONSENT_MESSAGE)
    }
    if (!approved) {
      throw new ViewBridgeError(DOWNLOAD_CONSENT_DENIED_CODE, DOWNLOAD_CONSENT_MESSAGE)
    }
  }

  /**
   * Host-mediated request path. Checks the advertised capability first, then
   * the bound view approval for `ui/download-file`, and only then calls the
   * host implementation.
   */
  async requestHost(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (this.disposed) {
      throw new ViewBridgeError(DOWNLOAD_CONSENT_EXPIRED_CODE, DOWNLOAD_CONSENT_MESSAGE)
    }
    const required = VIEW_HOST_METHOD_CAPABILITY[method]
    if (required && !this.hasHostCapability(required)) {
      throw new ViewBridgeError(HOST_CAPABILITY_MISSING_CODE, HOST_CAPABILITY_MISSING_MESSAGE)
    }
    if (method === 'ui/download-file') await this.approveDownload(params)
    if (!this.requestHostImpl) {
      throw new ViewBridgeError(HOST_CAPABILITY_MISSING_CODE, HOST_CAPABILITY_MISSING_MESSAGE)
    }
    return this.requestHostImpl(method, params)
  }

  /**
   * Minimal JSON-RPC handler for view messages. `tools/call` refusals use
   * `-32602` Invalid Params (the error the MCP Apps host gate returns for
   * hidden or unknown tools); host-method refusals include the stable `code`
   * in `error.data`.
   */
  async handleMessage(message: unknown): Promise<Record<string, unknown> | null> {
    const record = recordOf(message)
    if (!record || record.jsonrpc !== '2.0' || typeof record.method !== 'string') return null
    const id = record.id
    const params = recordOf(record.params) ?? {}
    try {
      if (record.method === 'tools/call') {
        const name = typeof params.name === 'string' ? params.name : ''
        const args = recordOf(params.arguments) ?? {}
        const result = await this.callTool(name, args)
        return { jsonrpc: '2.0', id, result }
      }
      if (Object.prototype.hasOwnProperty.call(VIEW_HOST_METHOD_CAPABILITY, record.method)) {
        const result = await this.requestHost(record.method, params)
        return { jsonrpc: '2.0', id, result }
      }
      return null
    } catch (error) {
      if (!(error instanceof ViewBridgeError)) throw error
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32602,
          message: error.message,
          data: { code: error.code },
        },
      }
    }
  }
}

export function createMcpAppsViewBridge(options: McpAppsViewBridgeOptions): McpAppsViewBridge {
  return new McpAppsViewBridge(options)
}
