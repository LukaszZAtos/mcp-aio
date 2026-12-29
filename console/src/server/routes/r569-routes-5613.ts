/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { Client as Client } from '@modelcontextprotocol/client'

export interface R569Deps {
  app?: Express
  InMemoryTransport: any
  MCP_CLIENT_PROFILES: any
  TOOL_GROUPS: any
  bridgeServersForOperator: any
  buildMcpServerInstance: any
  catalogDefinitions: any
  createMcpClient: any
  describeError: any
  neutralizeDiscoveryValue: any
  ownerAccessFor: any
  requireScope: any
  resolveMcpProfileSelection: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
}

export function register(app: Express, deps: R569Deps): void {
  const {
    InMemoryTransport,
    MCP_CLIENT_PROFILES,
    TOOL_GROUPS,
    bridgeServersForOperator,
    buildMcpServerInstance,
    catalogDefinitions,
    createMcpClient,
    describeError,
    neutralizeDiscoveryValue,
    ownerAccessFor,
    requireScope,
    resolveMcpProfileSelection,
    sendRedactedJson,
    stores,
  } = deps

  app.get('/api/tools/catalog', requireScope('traces:read'), async (req, res) => {
    const cleanup: { client: Client | null; closeServer: (() => Promise<void>) | null } = {
      client: null,
      closeServer: null,
    }
    const lifetime = new AbortController()
    let timedOut = false
    const timeoutRaw = Number.parseInt(process.env.AGENT_ENV_CATALOG_TIMEOUT_MS ?? '', 10)
    const limitMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 500 ? timeoutRaw : 15_000
    let timer: ReturnType<typeof setTimeout> | null = null
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        reject(new Error(`Katalog narzędzi nie odpowiedział w wyznaczonym czasie (${limitMs} ms).`))
      }, limitMs)
      timer.unref?.()
    })
    try {
      const payload = await Promise.race([
        timeout,
        (async () => {
          // Only the unfiltered internal registry is invariant across callers.
          // Keep mutable bridge schemas and macro definitions out of the cache.
          const dynamic = stores.patternAnalyzer.listCachedMacros().length > 0 ||
            stores.bridge.listCached().some((s: any) => s.enabled && s.exposeNativeTools)
          const key = dynamic ? null : stores.mcpValueBooster.cachedHealedDocSignature()
          const definitions = catalogDefinitions(key, async () => {
            const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
            const { server } = buildMcpServerInstance(stores, { enforcePolicyGates: false, internalCatalog: true })
            cleanup.closeServer = () => server.close()
            await server.connect(serverTransport)
            lifetime.signal.throwIfAborted()
            const catalogClient = await createMcpClient({ name: 'catalog-reader', version: stores.config.version })
            lifetime.signal.throwIfAborted()
            cleanup.client = catalogClient
            await catalogClient.connect(clientTransport)
            const { tools } = await catalogClient.listTools()
            lifetime.signal.throwIfAborted()
            return tools
          }, lifetime.signal)
          // R180: load policy rules once and evaluate every tool with the pure
          // matcher. Calling evaluateToolCall 382 times re-read the same files
          // (policies and approvals) on every tool, which made the catalog a
          // slow disk-heavy request under the small production heap.
          const [tools, bridgeServers, scopedEvents, policyRules] = await Promise.all([
            definitions,
            stores.bridge.list(),
            stores.traces.read({ limit: 1000, access: ownerAccessFor(req) }),
            stores.policies.listRules(),
          ])
          const traceAnalysis = stores.traces.analyzeSnapshot(scopedEvents)
          const recentTraceEvents = scopedEvents.slice(0, 240)
          const statsByTool = new Map(traceAnalysis.tools.map((item: any) => [item.tool, item]))
          const recentTracesByTool = new Map<string, typeof recentTraceEvents>()
          for (const ev of recentTraceEvents) {
            if (!ev.tool) continue
            const bucket = recentTracesByTool.get(ev.tool) ?? []
            if (bucket.length < 5) {
              bucket.push(ev)
              recentTracesByTool.set(ev.tool, bucket)
            }
          }
          // Roadmap P8: a tool belongs to the first group that lists it.
          const toolGroupByName = new Map<string, string>()
          for (const entry of TOOL_GROUPS) {
            for (const toolName of entry.tools) if (!toolGroupByName.has(toolName)) toolGroupByName.set(toolName, entry.group)
          }
          const policyMap = new Map<string, { action: string; riskLevel: string }>()
          for (const t of tools) {
            const evalRes = stores.policies.evaluateRulesPure(policyRules, t.name, {})
            policyMap.set(t.name, { action: evalRes.action, riskLevel: evalRes.riskLevel })
          }
          // The console search shows which client profiles carry a tool, next to
          // its group, so the registry stays the one source of truth for both.
          const profileSelections = MCP_CLIENT_PROFILES.map((profile: any) => ({
            id: profile.id,
            resolved: resolveMcpProfileSelection({ profile: profile.id }),
          }))
          const profilesForTool = (name: string, group: string): string[] =>
            profileSelections
              .filter(({ resolved }: any) => {
                if (!resolved.isFiltered) return true
                const included = resolved.effectiveGroups.includes(group) || resolved.allowedExtraTools.includes(name)
                return included && !resolved.excludedTools.includes(name)
              })
              .map(({ id }: any) => id)
          return {
            groups: TOOL_GROUPS,
            bridgeNativeToolsCount: tools.filter((t: any) => t.name.startsWith('bridge_')).length,
            tools: tools.map((t: any) => {
              const toolStat = statsByTool.get(t.name)
              const healedDoc = stores.mcpValueBooster.getCachedHealedDocstring(t.name)
              const descText = t.description ?? ''
              const schemaText = t.inputSchema ? JSON.stringify(t.inputSchema) : '{}'
              const estimatedSchemaTokens = Math.max(24, Math.ceil((descText.length + schemaText.length) / 4))
              const group = toolGroupByName.get(t.name) ?? 'system'
              return {
                name: t.name,
                title: t.title ?? t.name,
                // Roadmap P8: the catalogue shows the group glyph and the title the
                // tool advertises, so the console reads the same fields a client does.
                icons: (t as { icons?: unknown }).icons ?? [],
                group,
                profiles: profilesForTool(t.name, group),
                description: descText,
                originalDescription: healedDoc?.originalDescription ?? null,
                isHealed: Boolean(healedDoc),
                isMacroTool: t.name.startsWith('macro_') && t.name !== 'macro_tool_execute',
                estimatedSchemaTokens,
                inputSchema: t.inputSchema,
                // Roadmap P3: the catalog shows which tools answer with a structured
                // object, and the detail panel prints the shape it promises.
                outputSchema: t.outputSchema ?? null,
                annotations: t.annotations ?? null,
                policy: policyMap.get(t.name) ?? { action: 'allow', riskLevel: 'low' },
                isBridgedNative: t.name.startsWith('bridge_'),
                stats: toolStat
                  ? {
                      calls: (toolStat as any).calls,
                      errors: (toolStat as any).errors,
                      p50Ms: (toolStat as any).p50Ms,
                      averageTokens: (toolStat as any).averageTokens,
                    }
                  : null,
                recentTraces: recentTracesByTool.get(t.name) ?? [],
              }
            }),
            bridgeServers: neutralizeDiscoveryValue(
              bridgeServersForOperator(bridgeServers),
              'catalog.bridgeServers',
            ),
          }
        })(),
      ])
      sendRedactedJson(res, 200, payload)
    } catch (error: any) {
      sendRedactedJson(res, timedOut ? 503 : 500, { error: describeError(error) })
    } finally {
      lifetime.abort()
      if (timer) clearTimeout(timer)
      await cleanup.client?.close().catch(() => undefined)
      await cleanup.closeServer?.().catch(() => undefined)
    }
  })
}
