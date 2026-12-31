export interface AgentContext {
  sessionId: string
  agent: string
  /** R592: caller token id for per-key context pack limits. */
  tokenId?: string | null
}
