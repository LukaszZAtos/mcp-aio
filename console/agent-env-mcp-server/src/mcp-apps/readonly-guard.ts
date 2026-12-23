import { failCode, type ToolTextResult } from '../lib/result.js'
import {
  MCP_APPS_ATTACHED_TOOL_RESOURCE,
  MCP_APPS_TOOL_RESOURCE,
  mcpAppsToolVisibility,
} from './spec.js'

/**
 * R302 / T81: one read-only guard for every App/UI path.
 *
 * MCP Apps marks a tool as a UI action in several places:
 * - `_meta.ui.resourceUri` and `_meta.ui.visibility` (MCP Apps metadata);
 * - `_meta["ui/resourceUri"]` or any `ui/*` key (old flat UI resource link);
 * - a tool registered only for the app (`visibility` without `model`);
 * - a call through `mcp.call` / `mcp.callProjected` inside `code_mode_exec`,
 *   which the runtime routes through the same guarded tool wrapper.
 *
 * The guard is evaluated once in the shared `guarded` tool wrapper in
 * `runtime.ts`. A call is in an App/UI context when the request carries the
 * host-attested marker proposed in ext-apps issue #738
 * (`_meta["io.modelcontextprotocol/ui"].initiator === "app"`), or when the
 * tool is app-only. In that context any write or side-effect tool is refused
 * with one stable error that never echoes argument values.
 *
 * `mcp_apps_status` is annotated readOnlyHint=true, but its optional
 * `approvalId` + `decision` inputs decide an out-of-band approval. Those
 * inputs are a side effect and are refused in an App/UI context too.
 */
export const UI_HOST_READ_ONLY_CODE = 'UI_HOST_READ_ONLY'
/**
 * R409 / T132: one clear refusal code when a model-context `tools/call`
 * targets a tool whose visibility is app-only (`_meta.ui.visibility: ["app"]`).
 */
export const APP_ONLY_TOOL_CODE = 'APP_ONLY_TOOL'
export const APP_ONLY_TOOL_MESSAGE = 'This tool is available only to an MCP Apps app context.'
export const APP_ONLY_TOOL_HINT =
  'Call this helper from its MCP Apps view. The model cannot list or call app-only tools.'
export const APP_TOOL_NOT_VISIBLE_CODE = 'APP_TOOL_NOT_VISIBLE'
export const APP_TOOL_NOT_VISIBLE_MESSAGE = 'This tool is not available to an MCP Apps view.'
export const APP_TOOL_NOT_VISIBLE_HINT =
  'The tool declares _meta.ui.visibility without "app". The host must refuse this view call; ask the agent to call the tool outside the view.'
export const UI_HOST_READ_ONLY_MESSAGE = 'This action is not available to UI hosts.'
export const UI_HOST_READ_ONLY_HINT =
  'UI hosts can call read-only tools only. Nothing ran and no state changed. Ask the agent to run this action outside the view, or use the operator CLI or console route.'

const MCP_APPS_META_KEY = 'io.modelcontextprotocol/ui'

/** Read-only tools with one conditional argument-level side effect. */
export const UI_CONDITIONAL_SIDE_EFFECT_ARGS: Readonly<Record<string, readonly string[]>> = {
  mcp_apps_status: ['approvalId', 'decision'],
}

export interface UiToolExposure {
  /** True when the tool carries any MCP Apps or UI marker. */
  uiMarked: boolean
  /** True when the tool is callable by an app but not by the model. */
  appOnly: boolean
  /** Markers found on the tool definition; empty when the tool is plain. */
  markers: string[]
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/**
 * Lists every marker that exposes a tool to a UI host. The known MCP Apps
 * tool map is included so a lazy or template registration that loses `_meta`
 * in the middle still classifies the tool correctly.
 */
export function uiToolExposure(tool: string, toolConfig: unknown): UiToolExposure {
  const markers: string[] = []
  let appOnly = false
  const config = recordOf(toolConfig)
  const meta = recordOf(config?._meta)
  if (meta) {
    const ui = recordOf(meta.ui)
    if (ui) {
      if (typeof ui.resourceUri === 'string' && ui.resourceUri.trim()) markers.push('_meta.ui.resourceUri')
      const visibility = Array.isArray(ui.visibility) ? ui.visibility : null
      if (visibility?.includes('app')) {
        markers.push('_meta.ui.visibility:app')
        if (!visibility.includes('model')) {
          appOnly = true
          markers.push('app-only')
        }
      }
    }
    if (typeof meta['ui/resourceUri'] === 'string' && String(meta['ui/resourceUri']).trim()) {
      markers.push('_meta["ui/resourceUri"]')
    }
    for (const key of Object.keys(meta)) {
      if (key.startsWith('ui/') && key !== 'ui/resourceUri') markers.push(`_meta["${key}"]`)
    }
  }
  if (
    Object.prototype.hasOwnProperty.call(MCP_APPS_TOOL_RESOURCE, tool) ||
    Object.prototype.hasOwnProperty.call(MCP_APPS_ATTACHED_TOOL_RESOURCE, tool)
  ) {
    markers.push('mcp_apps_tool_map')
  }
  const unique = [...new Set(markers)]
  return { uiMarked: unique.length > 0, appOnly, markers: unique }
}

/**
 * True when the request `_meta` (or the SDK envelope copy) carries the
 * host-attested app-origin marker proposed in ext-apps issue #738:
 * `_meta["io.modelcontextprotocol/ui"] = { "initiator": "app" }`.
 * A missing marker is unknown for a dual-visible tool, not proof that the model
 * called; for an app-only tool `appOnlyToolRefusal` treats a missing marker as
 * a model-context call and refuses it.
 */
export function isAppUiRequestMeta(meta: unknown): boolean {
  const record = recordOf(meta)
  if (!record) return false
  const namespaced = recordOf(record[MCP_APPS_META_KEY])
  return namespaced?.initiator === 'app'
}

/**
 * True when a call changes state. A tool without `readOnlyHint: true` is a
 * write tool. A read-only annotated tool with a declared conditional side
 * effect (today only the `mcp_apps_status` approval decision) is a side effect
 * only when one of those inputs is present.
 */
export function isSideEffectInvocation(
  tool: string,
  args: Record<string, unknown>,
  readOnlyHint: boolean,
): boolean {
  if (!readOnlyHint) return true
  const conditional = UI_CONDITIONAL_SIDE_EFFECT_ARGS[tool]
  return Boolean(conditional?.some((key) => args[key] !== undefined))
}

export interface AppOnlyToolGuardInput {
  tool: string
  toolConfig: unknown
  requestMeta: unknown
}

/**
 * R409 / T132: an app-only tool is callable only with the app-context marker.
 * A model-context call (no marker) is refused with one fixed reason code before
 * any policy, approval, audit or handler step. An app-context call returns
 * `null` here and continues through the normal guarded wrapper (policy,
 * approvals, audit, read-only floor).
 */
export function appOnlyToolRefusal(input: AppOnlyToolGuardInput): ToolTextResult | null {
  if (isAppUiRequestMeta(input.requestMeta)) return null
  const exposure = uiToolExposure(input.tool, input.toolConfig)
  if (!exposure.appOnly) return null
  return failCode(APP_ONLY_TOOL_CODE, APP_ONLY_TOOL_MESSAGE, APP_ONLY_TOOL_HINT)
}

/**
 * R480: the inverse of `appOnlyToolRefusal`. An app-context `tools/call` for
 * a tool whose `_meta.ui.visibility` does not include `"app"` (explicit
 * `["model"]`, `[]`, malformed, or absent from the app-visible list) is refused
 * before policy, approval, audit or the handler. GHSA-6977-jcvm-w66h.
 */
export function appVisibilityRefusal(input: AppOnlyToolGuardInput): ToolTextResult | null {
  if (!isAppUiRequestMeta(input.requestMeta)) return null
  if (mcpAppsToolVisibility(input.toolConfig).appVisible) return null
  return failCode(APP_TOOL_NOT_VISIBLE_CODE, APP_TOOL_NOT_VISIBLE_MESSAGE, APP_TOOL_NOT_VISIBLE_HINT)
}

export interface UiHostGuardInput {
  tool: string
  args: Record<string, unknown>
  readOnlyHint: boolean
  toolConfig: unknown
  requestMeta: unknown
}

/**
 * The one guard. Returns `null` when the call is allowed and a fixed,
 * argument-free refusal when it is a write or side effect in an App/UI
 * context.
 */
export function uiHostGuardRefusal(input: UiHostGuardInput): ToolTextResult | null {
  if (!isSideEffectInvocation(input.tool, input.args, input.readOnlyHint)) return null
  const exposure = uiToolExposure(input.tool, input.toolConfig)
  const appContext = isAppUiRequestMeta(input.requestMeta) || exposure.appOnly
  if (!appContext) return null
  return failCode(UI_HOST_READ_ONLY_CODE, UI_HOST_READ_ONLY_MESSAGE, UI_HOST_READ_ONLY_HINT)
}
