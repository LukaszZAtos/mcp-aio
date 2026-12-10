import type {
  AgentStateSyncBroadcastFrame,
  AgentStateSyncDomain,
  AgentStateSyncEvent,
} from '../types'

export const AGENT_STATE_SYNC_CHANNEL_NAME = 'mcp_aio_agent_state_sync_v1'
const STORAGE_FALLBACK_KEY = 'mcp_aio_agent_state_sync_fallback_v1'

function generateTabInstanceId(): string {
  const rand = Math.random().toString(16).slice(2, 8)
  const ts = Date.now().toString(36).slice(-4)
  return `tab_${rand}${ts}`
}

const localTabInstanceId: string = generateTabInstanceId()
const connectedPeerTabIds = new Set<string>([localTabInstanceId])
const seenFrameIds = new Set<string>()
const listeners = new Set<(frame: AgentStateSyncBroadcastFrame) => void>()

let broadcastChannel: BroadcastChannel | null = null
let initialized = false

function rememberFrameId(frameId: string): boolean {
  if (seenFrameIds.has(frameId)) return false
  seenFrameIds.add(frameId)
  if (seenFrameIds.size > 400) {
    const first = seenFrameIds.values().next().value
    if (first) seenFrameIds.delete(first)
  }
  return true
}

function handleIncomingFrame(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return
  const frame = raw as Partial<AgentStateSyncBroadcastFrame>
  if (!frame.frameId || typeof frame.frameId !== 'string') return
  if (!frame.originTabId || typeof frame.originTabId !== 'string') return

  if (!rememberFrameId(frame.frameId)) {
    return
  }

  connectedPeerTabIds.add(frame.originTabId)

  if (frame.type === 'tab_hello' && frame.originTabId !== localTabInstanceId) {
    // Reply with tab_ack so the newly opened tab immediately discovers all existing open tabs
    postRawFrame({
      frameId: `ack_${localTabInstanceId}_${Date.now().toString(36)}`,
      type: 'tab_ack',
      channelName: AGENT_STATE_SYNC_CHANNEL_NAME,
      originTabId: localTabInstanceId,
      domain: 'agent_session',
      action: 'peer_tab_ack',
      entityKey: localTabInstanceId,
      summary: `Karta ${localTabInstanceId} potwierdziła obecność na szynie BroadcastChannel.`,
      emittedAt: new Date().toISOString(),
    })
  }

  const normalized: AgentStateSyncBroadcastFrame = {
    frameId: frame.frameId,
    type: frame.type ?? 'state_mutation',
    channelName: frame.channelName ?? AGENT_STATE_SYNC_CHANNEL_NAME,
    originTabId: frame.originTabId,
    domain: frame.domain ?? 'shared_memory',
    action: frame.action ?? 'state_updated',
    entityKey: frame.entityKey ?? 'global',
    summary: frame.summary ?? 'Zaktualizowano współdzielony stan środowiska MCP.',
    monotonicRevision: frame.monotonicRevision,
    stateVectorSha256: frame.stateVectorSha256,
    event: frame.event ?? null,
    emittedAt: frame.emittedAt ?? new Date().toISOString(),
  }

  for (const listener of listeners) {
    try {
      listener(normalized)
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

function postRawFrame(frame: AgentStateSyncBroadcastFrame): void {
  rememberFrameId(frame.frameId)
  if (broadcastChannel) {
    try {
      broadcastChannel.postMessage(frame)
    } catch {
      // Fallback to storage event if BroadcastChannel is closed
    }
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(frame))
    } catch {
      // Ignore quota or private browsing storage restrictions
    }
  }
}

export function initAgentStateSyncService(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      broadcastChannel = new BroadcastChannel(AGENT_STATE_SYNC_CHANNEL_NAME)
      broadcastChannel.onmessage = (event: MessageEvent) => {
        handleIncomingFrame(event.data)
      }
    } catch {
      broadcastChannel = null
    }
  }

  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === STORAGE_FALLBACK_KEY && event.newValue) {
      try {
        const parsed = JSON.parse(event.newValue) as unknown
        handleIncomingFrame(parsed)
      } catch {
        // Ignore malformed payload
      }
    }
  })

  // Announce this tab instance on the BroadcastChannel bus
  postRawFrame({
    frameId: `hello_${localTabInstanceId}_${Date.now().toString(36)}`,
    type: 'tab_hello',
    channelName: AGENT_STATE_SYNC_CHANNEL_NAME,
    originTabId: localTabInstanceId,
    domain: 'agent_session',
    action: 'peer_tab_connected',
    entityKey: localTabInstanceId,
    summary: `Karta przeglądarki ${localTabInstanceId} dołączyła do szyny BroadcastChannel (${AGENT_STATE_SYNC_CHANNEL_NAME}).`,
    emittedAt: new Date().toISOString(),
  })
}

export function getLocalTabInstanceId(): string {
  return localTabInstanceId
}

export function getConnectedPeerTabIds(): string[] {
  return Array.from(connectedPeerTabIds)
}

export function isBroadcastChannelSupported(): boolean {
  return typeof BroadcastChannel !== 'undefined'
}

export function broadcastAgentStateMutation(input: {
  domain: AgentStateSyncDomain
  action: string
  entityKey: string
  summary: string
  monotonicRevision?: number
  stateVectorSha256?: string
  event?: AgentStateSyncEvent | null
}): AgentStateSyncBroadcastFrame {
  initAgentStateSyncService()
  const frame: AgentStateSyncBroadcastFrame = {
    frameId:
      input.event?.id ??
      `sync_frame_${localTabInstanceId}_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 6)}`,
    type: 'state_mutation',
    channelName: AGENT_STATE_SYNC_CHANNEL_NAME,
    originTabId: localTabInstanceId,
    domain: input.domain,
    action: input.action,
    entityKey: input.entityKey,
    summary: input.summary,
    monotonicRevision: input.monotonicRevision ?? input.event?.monotonicRevision,
    stateVectorSha256: input.stateVectorSha256 ?? input.event?.stateVectorSha256,
    event: input.event ?? null,
    emittedAt: new Date().toISOString(),
  }

  postRawFrame(frame)

  // Notify local listeners as well so the active tab's state-sync bar reflects the outgoing broadcast
  for (const listener of listeners) {
    try {
      listener(frame)
    } catch {
      // Ignore individual subscriber errors
    }
  }

  return frame
}

export function subscribeAgentStateSync(
  listener: (frame: AgentStateSyncBroadcastFrame) => void,
): () => void {
  initAgentStateSyncService()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifyCrossTabMutationFromApi(
  method: string,
  path: string,
  requestBody: unknown,
  responseData: unknown,
): void {
  const upperMethod = method.toUpperCase()
  if (upperMethod === 'GET') return

  // Skip read-only POST endpoints (like search, simulate, ticket, or analyze)
  if (
    path.includes('/events/ticket') ||
    path.includes('/search') ||
    path.includes('/simulate') ||
    path.includes('/skill-suggestions') && !path.includes('/apply') ||
    path.includes('/state-sync/sessions/sync')
  ) {
    return
  }

  // If the server returned a stateSyncEvent or event directly, broadcast it over BroadcastChannel
  if (responseData && typeof responseData === 'object') {
    const respObj = responseData as Record<string, unknown>
    const embeddedEvent =
      (respObj.stateSyncEvent as AgentStateSyncEvent | undefined) ??
      (path === '/api/state-sync/broadcast' ? (respObj.event as AgentStateSyncEvent | undefined) : undefined)

    if (embeddedEvent && typeof embeddedEvent === 'object' && embeddedEvent.id && embeddedEvent.domain) {
      broadcastAgentStateMutation({
        domain: embeddedEvent.domain,
        action: embeddedEvent.action,
        entityKey: embeddedEvent.entityKey,
        summary: embeddedEvent.summary,
        monotonicRevision: embeddedEvent.monotonicRevision,
        stateVectorSha256: embeddedEvent.stateVectorSha256,
        event: embeddedEvent,
      })
      return
    }
  }

  const reqObj =
    requestBody && typeof requestBody === 'object' ? (requestBody as Record<string, unknown>) : {}

  if (path.startsWith('/api/policies/') || path.startsWith('/api/approvals/') || path.includes('compliance-auditor/remediate')) {
    const ruleId =
      path.startsWith('/api/policies/')
        ? decodeURIComponent(path.replace('/api/policies/', ''))
        : typeof reqObj.findingId === 'string'
          ? reqObj.findingId
          : 'policy-gate'
    broadcastAgentStateMutation({
      domain: 'policy',
      action: upperMethod === 'PUT' ? 'policy_rule_updated' : 'policy_gate_changed',
      entityKey: ruleId,
      summary: `Zmodyfikowano politykę bezpieczeństwa (${ruleId}) w karcie ${localTabInstanceId} — natychmiastowa synchronizacja między kartami przez BroadcastChannel.`,
    })
    return
  }

  if (
    path.startsWith('/api/skills') ||
    path.startsWith('/api/coordination-hub/universal-registry') ||
    path.startsWith('/api/dojo/skill-suggestions/apply') ||
    path.startsWith('/api/coordination-hub/federate-toolbelt')
  ) {
    const slug =
      typeof reqObj.slug === 'string'
        ? reqObj.slug
        : typeof reqObj.name === 'string'
          ? reqObj.name
          : typeof reqObj.skillSlug === 'string'
            ? reqObj.skillSlug
            : 'universal-skill'
    const domain: AgentStateSyncDomain = path.includes('universal-registry')
      ? 'universal_registry'
      : 'skill'
    broadcastAgentStateMutation({
      domain,
      action: upperMethod === 'DELETE' ? 'skill_deleted' : 'skill_synced',
      entityKey: slug,
      summary: `Zaktualizowano skill "${slug}" w karcie ${localTabInstanceId} — wszystkie aktywne sesje agentów otrzymały nową definicję przez BroadcastChannel.`,
    })
    return
  }

  if (
    path.startsWith('/api/memory') ||
    path.startsWith('/api/coordination-hub/blackboard') ||
    path.startsWith('/api/knowledge-vault') ||
    path.startsWith('/api/graph') ||
    path.startsWith('/api/coordination-hub/sync-checkpoints')
  ) {
    const memKey =
      typeof reqObj.key === 'string'
        ? reqObj.key
        : typeof reqObj.slug === 'string'
          ? reqObj.slug
          : typeof reqObj.label === 'string'
            ? reqObj.label
            : 'shared-mcp-memory'
    const domain: AgentStateSyncDomain = path.includes('blackboard')
      ? 'blackboard'
      : 'shared_memory'
    broadcastAgentStateMutation({
      domain,
      action: upperMethod === 'DELETE' ? 'memory_deleted' : 'memory_upserted',
      entityKey: memKey,
      summary: `Zmodyfikowano współdzieloną pamięć MCP ("${memKey}") w karcie ${localTabInstanceId} — rozgłoszono aktualizację przez BroadcastChannel.`,
    })
  }
}
