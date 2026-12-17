import { TOOL_GROUPS } from '../tools/env.js'

export interface McpToolAnnotationsMeta {
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: boolean
}

export interface SemanticCatalogToolCandidate {
  name: string
  group: string
  source: 'builtin' | 'bridge' | 'macro'
  title: string
  description: string
  inputSchema?: Record<string, unknown>
  annotations?: Partial<McpToolAnnotationsMeta> | null
  bridgeServer?: {
    id: string
    name: string
    remoteToolName: string
    nativeMounted: boolean
  }
}

export interface SemanticToolSearchOptions {
  query: string
  group?: string | null
  onlyReadOnly?: boolean
  excludeDestructive?: boolean
  includeSchema?: boolean
  limit?: number
}

export interface SemanticToolSearchHit {
  tool: string
  group: string
  source: 'builtin' | 'bridge'
  title: string
  description: string
  annotations: McpToolAnnotationsMeta
  requiredParams: string[]
  optionalParams: string[]
  matchedTerms: string[]
  relevanceScore: number
  callHint: string
  gatewayDispatchHint: string
  bridgeServer?: {
    id: string
    name: string
    remoteToolName: string
    nativeMounted: boolean
  }
  inputSchema?: Record<string, unknown>
}

export interface DiscoveryBenchmarkCaseResult {
  id: string
  intentQuery: string
  expectedTools: string[]
  legacySubstringTop5: string[]
  semanticBm25Top5: string[]
  legacyHitAt5: boolean
  semanticHitAt5: boolean
  semanticRank: number | null
}

export interface DiscoveryBenchmarkReport {
  evaluatedCases: number
  legacyRecallAt5Pct: number
  semanticRecallAt5Pct: number
  recallLiftPctPoints: number
  semanticMrr: number
  cases: DiscoveryBenchmarkCaseResult[]
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'do',
  'for',
  'from',
  'how',
  'i',
  'in',
  'into',
  'is',
  'it',
  'na',
  'nie',
  'o',
  'od',
  'of',
  'on',
  'or',
  'po',
  'pod',
  'przez',
  'the',
  'to',
  'use',
  'w',
  'we',
  'with',
  'z',
  'za',
  'ze',
  'dla',
  'lub',
  'oraz',
  'jak',
  'czy',
])

/**
 * Bilingual EN/PL domain intent synonym clusters so multi-word natural queries
 * from AI agents map accurately onto MCP tool identifiers and schemas.
 */
const INTENT_SYNONYM_CLUSTERS: ReadonlyArray<ReadonlyArray<string>> = [
  ['rollback', 'undo', 'revert', 'cofnij', 'przywróć', 'przywroc', 'tx', 'transaction', 'transakcja'],
  ['vram', 'gpu', 'tensor', 'cuda', 'hardware', 'sprzet', 'sprzęt', 'overload', 'przeciazenie', 'przeciążenie'],
  ['cpu', 'ram', 'memory', 'heap', 'pamiec', 'pamięć', 'telemetry', 'telemetria', 'monitor'],
  ['sqlite', 'sql', 'db', 'database', 'baza', 'query', 'zapytanie', 'table', 'tabela', 'schema', 'schemat'],
  ['file', 'files', 'fs', 'plik', 'pliki', 'directory', 'folder', 'katalog', 'read', 'write', 'edit', 'patch'],
  ['fuzzy', 'patch', 'diff', 'indentation', 'wciecia', 'wcięcia', 'łatka', 'latka'],
  ['symbol', 'symbols', 'ast', 'skeleton', 'signatures', 'sygnatury', 'kod', 'outline'],
  ['git', 'commit', 'branch', 'repo', 'repository', 'repozytorium', 'gałąź', 'galaz', 'diff'],
  ['lock', 'locks', 'lease', 'leases', 'blokada', 'dzierzawa', 'dzierżawa', 'mutex', 'ownedpaths', 'claim'],
  ['handoff', 'handover', 'delegate', 'transfer', 'przekazanie', 'przekaz', 'przekaż', 'capsule', 'kapsula'],
  ['swarm', 'multiagent', 'orchestrator', 'team', 'roj', 'rój', 'zespol', 'zespół', 'auction', 'aukcja', 'consensus'],
  ['security', 'audit', 'vulnerability', 'injection', 'bezpieczenstwo', 'bezpieczeństwo', 'audyt', 'secrets', 'sekrety', 'wyciek', 'klucz', 'hygiene'],
  ['test', 'tests', 'verify', 'verification', 'typecheck', 'tsc', 'build', 'e2e', 'gate', 'sprawdz', 'sprawdź', 'weryfikacja'],
  ['browser', 'chromium', 'cdp', 'webpage', 'dom', 'screenshot', 'przegladarka', 'przeglądarka', 'accessibility', 'a11y', 'wcag', 'dostepnosc', 'dostępność'],
  ['cost', 'budget', 'roi', 'tokens', 'finops', 'usd', 'koszt', 'budzet', 'budżet', 'forecast', 'prognoza', 'cache'],
  ['goal', 'goals', 'objective', 'criteria', 'cel', 'cele', 'kryteria', 'brief', 'autopilot'],
  ['snapshot', 'checkpoint', 'ed25519', 'signature', 'podpis', 'podpisany', 'kryptograficznie', 'backup', 'migawka', 'restore'],
  ['rag', 'vector', 'embedding', 'semantic', 'knowledge', 'vault', 'skarbiec', 'wiedza', 'blackboard', 'graph'],
  ['workflow', 'pipeline', 'macro', 'batch', 'potok', 'automatyzacja', 'cron', 'schedule', 'harmonogram', 'dojo'],
  ['sandbox', 'vm', 'isolated', 'piaskownica', 'exec', 'code'],
  ['webhook', 'webhooks', 'alert', 'notification', 'powiadomienie', 'slack', 'pagerduty'],
  ['artifact', 'artifacts', 'spill', 'spilled', 'overflow', 'grep', 'przelany', 'przeszukaj', 'artefakt', 'artefakty'],
]

const SYNONYM_LOOKUP = (() => {
  const map = new Map<string, Set<string>>()
  const registerKey = (key: string, peers: string[]) => {
    if (!key || key.length < 2) return
    let bucket = map.get(key)
    if (!bucket) {
      bucket = new Set<string>()
      map.set(key, bucket)
    }
    for (const peer of peers) {
      if (peer !== key) bucket.add(peer)
    }
  }
  for (const cluster of INTENT_SYNONYM_CLUSTERS) {
    const normalizedCluster = cluster.map((t) => normalizeFold(t))
    for (const term of normalizedCluster) {
      registerKey(term, normalizedCluster)
      const stemmed = simpleStem(term)
      if (stemmed !== term && stemmed.length >= 4) {
        registerKey(stemmed, normalizedCluster)
      }
    }
  }
  return map
})()

export function normalizeFold(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
}

export function tokenizeIdentifierAndProse(text: string): string[] {
  if (!text) return []
  // Split camelCase before folding
  const camelSplit = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  const folded = normalizeFold(camelSplit)
  const rawTokens = folded.split(/[^a-z0-9]+/).filter(Boolean)
  const out: string[] = []
  for (const tok of rawTokens) {
    if (tok.length < 2) continue
    if (STOP_WORDS.has(tok)) continue
    out.push(tok)
  }
  return out
}

export function normalizeToolAnnotations(
  toolName: string,
  raw?: Partial<McpToolAnnotationsMeta> | null,
): McpToolAnnotationsMeta {
  const inferredReadOnly =
    raw?.readOnlyHint !== undefined
      ? Boolean(raw.readOnlyHint)
      : /(?:_list|_get|_read|_search|_query|_status|_overview|_check|_report|_analyze|_forecast|_inspect|_verify|_diff|_schema|_history|_logs|_poll|_probe)$/.test(
          toolName,
        ) && !/(?:_delete|_remove|_destroy|_reset|_write|_edit|_commit|_deploy)/.test(toolName)

  const inferredDestructive =
    raw?.destructiveHint !== undefined
      ? Boolean(raw.destructiveHint)
      : /(?:_delete|_remove|_destroy|_reset|_revoke|_prune|_rollback)/.test(toolName)

  const inferredIdempotent =
    raw?.idempotentHint !== undefined
      ? Boolean(raw.idempotentHint)
      : inferredReadOnly || /(?:_set|_verify|_repin|_toggle)/.test(toolName)

  const inferredOpenWorld =
    raw?.openWorldHint !== undefined
      ? Boolean(raw.openWorldHint)
      : toolName.startsWith('bridge_') ||
        /^(?:http_|web_|browser_|pages_|mcp_bridge_|ai_)/.test(toolName)

  return {
    readOnlyHint: inferredReadOnly,
    destructiveHint: inferredReadOnly ? false : inferredDestructive,
    idempotentHint: inferredIdempotent,
    openWorldHint: inferredOpenWorld,
  }
}

export function extractSchemaParameters(schema?: Record<string, unknown>): {
  requiredParams: string[]
  optionalParams: string[]
  allParamsText: string
} {
  const propsObj =
    schema && typeof schema.properties === 'object' && schema.properties && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, Record<string, unknown>>)
      : {}
  const props = Object.keys(propsObj)
  const reqSet = new Set(
    Array.isArray(schema?.required) ? schema!.required.filter((x): x is string => typeof x === 'string') : [],
  )
  const paramDescriptions: string[] = []
  for (const [k, def] of Object.entries(propsObj)) {
    paramDescriptions.push(k)
    if (def && typeof def.description === 'string') {
      paramDescriptions.push(def.description.slice(0, 120))
    }
    if (def && Array.isArray(def.enum)) {
      paramDescriptions.push(def.enum.slice(0, 12).map(String).join(' '))
    }
  }
  return {
    requiredParams: props.filter((p) => reqSet.has(p)),
    optionalParams: props.filter((p) => !reqSet.has(p)),
    allParamsText: paramDescriptions.join(' '),
  }
}

function simpleStem(token: string): string {
  // Polish & English inflectional suffix normalization (preserving >= 4 char stem)
  const plEnSuffixes = ['osci', 'ach', 'ami', 'owi', 'ych', 'ego', 'osc', 'ing', 'ow', 'ed', 'es']
  for (const suf of plEnSuffixes) {
    if (token.length >= suf.length + 4 && token.endsWith(suf)) {
      return token.slice(0, -suf.length)
    }
  }
  if (token.length >= 6 && (token.endsWith('ka') || token.endsWith('ki') || token.endsWith('ek') || token.endsWith('ie') || token.endsWith('ow'))) {
    return token.slice(0, -2)
  }
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1)
  return token
}

interface IndexedToolDoc {
  candidate: SemanticCatalogToolCandidate
  annotations: McpToolAnnotationsMeta
  params: ReturnType<typeof extractSchemaParameters>
  foldedFullName: string
  foldedHaystack: string
  nameTokens: Set<string>
  nameStems: Set<string>
  groupTokens: Set<string>
  paramTokens: Set<string>
  allTermFreq: Map<string, number>
  docLen: number
}

export function runSemanticToolSearch(
  candidates: SemanticCatalogToolCandidate[],
  options: SemanticToolSearchOptions,
): {
  total: number
  returned: number
  ttlMs: number
  queryTokens: string[]
  expandedSynonyms: string[]
  matches: SemanticToolSearchHit[]
} {
  const rawQuery = (options.query ?? '').trim()
  const foldedQuery = normalizeFold(rawQuery)
  const groupFilter = options.group?.trim().toLowerCase() || null
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 25), 1), 100)

  // Pre-filter by group and annotation constraints
  const filteredCandidates = candidates.filter((cand) => {
    if (groupFilter) {
      const grpLower = cand.group.toLowerCase()
      const matchesGroup =
        grpLower === groupFilter ||
        (groupFilter === 'bridge' && grpLower === 'mcp_bridge') ||
        (groupFilter === 'macro' && cand.source === 'macro')
      if (!matchesGroup) return false
    }
    const ann = normalizeToolAnnotations(cand.name, cand.annotations)
    if (options.onlyReadOnly && !ann.readOnlyHint) return false
    if (options.excludeDestructive && ann.destructiveHint) return false
    return true
  })

  const docs: IndexedToolDoc[] = []
  const docFreq = new Map<string, number>()
  let totalDocLen = 0

  for (const cand of filteredCandidates) {
    const annotations = normalizeToolAnnotations(cand.name, cand.annotations)
    const params = extractSchemaParameters(cand.inputSchema)
    const nameToks = tokenizeIdentifierAndProse(cand.name)
    const groupToks = tokenizeIdentifierAndProse(cand.group)
    const titleToks = tokenizeIdentifierAndProse(cand.title)
    const descToks = tokenizeIdentifierAndProse(cand.description)
    const paramToks = tokenizeIdentifierAndProse(params.allParamsText)

    // Field-weighted term frequency for Okapi BM25F
    const tf = new Map<string, number>()
    const addWeighted = (tokens: string[], weight: number) => {
      for (const t of tokens) {
        tf.set(t, (tf.get(t) ?? 0) + weight)
        const st = simpleStem(t)
        if (st !== t) {
          tf.set(st, (tf.get(st) ?? 0) + weight * 0.75)
        }
      }
    }
    addWeighted(nameToks, 4.0)
    addWeighted(groupToks, 2.2)
    addWeighted(titleToks, 2.5)
    addWeighted(paramToks, 1.8)
    addWeighted(descToks, 1.0)

    let docLen = 0
    for (const [term, count] of tf.entries()) {
      docLen += count
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1)
    }
    totalDocLen += docLen

    docs.push({
      candidate: cand,
      annotations,
      params,
      foldedFullName: normalizeFold(cand.name),
      foldedHaystack: normalizeFold(
        `${cand.name} ${cand.group} ${cand.title} ${cand.description} ${params.allParamsText}`,
      ),
      nameTokens: new Set(nameToks),
      nameStems: new Set(nameToks.map(simpleStem)),
      groupTokens: new Set(groupToks),
      paramTokens: new Set(paramToks),
      allTermFreq: tf,
      docLen: Math.max(1, docLen),
    })
  }

  const queryTokens = tokenizeIdentifierAndProse(rawQuery)
  const expandedSynonymSet = new Set<string>()
  for (const qt of queryTokens) {
    const direct = SYNONYM_LOOKUP.get(qt)
    if (direct) {
      for (const syn of direct) {
        if (!queryTokens.includes(syn)) expandedSynonymSet.add(syn)
      }
    }
    const stemmed = simpleStem(qt)
    const stemSyns = SYNONYM_LOOKUP.get(stemmed)
    if (stemSyns) {
      for (const syn of stemSyns) {
        if (!queryTokens.includes(syn)) expandedSynonymSet.add(syn)
      }
    }
  }
  const expandedSynonyms = Array.from(expandedSynonymSet).slice(0, 18)

  const N = Math.max(1, docs.length)
  const avgDl = totalDocLen / N
  const k1 = 1.35
  const b = 0.65

  const scoredHits: Array<{
    doc: IndexedToolDoc
    score: number
    matchedTerms: string[]
    hasDirectMatch: boolean
    synonymMatchedCount: number
  }> = []

  for (const doc of docs) {
    if (!foldedQuery) {
      const baseScore = doc.candidate.source === 'macro' ? 15 : 10
      scoredHits.push({
        doc,
        score: baseScore,
        matchedTerms: [],
        hasDirectMatch: true,
        synonymMatchedCount: 0,
      })
      continue
    }

    let score = 0
    let substringMatched = false
    const matchedTerms = new Set<string>()

    // 1. Exact / contiguous substring bonuses (preserves 100% legacy recall & exact-name top rank)
    if (doc.foldedFullName === foldedQuery) {
      score += 180
      substringMatched = true
      matchedTerms.add(doc.candidate.name)
    } else if (doc.foldedFullName.includes(foldedQuery)) {
      score += 85
      substringMatched = true
      matchedTerms.add(foldedQuery)
    } else if (doc.foldedHaystack.includes(foldedQuery)) {
      score += 42
      substringMatched = true
      matchedTerms.add(foldedQuery)
    }

    // 2. Multi-token BM25F scoring across primary query tokens
    let primaryMatchedCount = 0
    for (const qt of queryTokens) {
      const st = simpleStem(qt)
      const exactTf = doc.allTermFreq.get(qt) ?? 0
      const stemTf = st !== qt ? (doc.allTermFreq.get(st) ?? 0) : 0
      const effectiveTf = Math.max(exactTf, stemTf)

      if (effectiveTf > 0) {
        const df = docFreq.get(exactTf > 0 ? qt : st) ?? 1
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
        const bm25Term =
          idf * ((effectiveTf * (k1 + 1)) / (effectiveTf + k1 * (1 - b + b * (doc.docLen / avgDl))))
        score += bm25Term * 12
        primaryMatchedCount += 1
        matchedTerms.add(qt)
      } else if (qt.length >= 4) {
        // Prefix match fallback (e.g. "orchestr" -> "orchestrator", "transact" -> "transaction")
        let prefixMatched = false
        for (const term of doc.allTermFreq.keys()) {
          if (term.startsWith(qt) || qt.startsWith(term)) {
            if (Math.min(term.length, qt.length) >= 4) {
              prefixMatched = true
              break
            }
          }
        }
        if (prefixMatched) {
          score += 7.5
          primaryMatchedCount += 1
          matchedTerms.add(`${qt}*`)
        }
      }

      if (doc.nameTokens.has(qt) || doc.nameStems.has(st)) {
        score += 14
      } else if (doc.groupTokens.has(qt)) {
        score += 6
      } else if (doc.paramTokens.has(qt)) {
        score += 5
      }
    }

    // 3. Bilingual intent synonym expansion (weighted lower than direct query tokens)
    let synonymMatchedCount = 0
    for (const syn of expandedSynonyms) {
      const synTf = doc.allTermFreq.get(syn) ?? 0
      if (synTf > 0) {
        const df = docFreq.get(syn) ?? 1
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
        score += idf * 5.5 + (doc.nameTokens.has(syn) ? 8 : 0)
        synonymMatchedCount += 1
        matchedTerms.add(`~${syn}`)
      }
    }

    // 4. Multi-term coverage synergy bonus when >=2 query concepts co-occur in the same tool
    if (queryTokens.length >= 2) {
      const totalConceptsMatched = Math.min(queryTokens.length, primaryMatchedCount + Math.min(1, synonymMatchedCount))
      if (primaryMatchedCount === queryTokens.length) {
        score *= 1.45
      } else if (totalConceptsMatched >= 2) {
        score *= 1.2
      }
    }

    if (score > 0.5) {
      scoredHits.push({
        doc,
        score: Math.round(score * 100) / 100,
        matchedTerms: Array.from(matchedTerms).slice(0, 8),
        hasDirectMatch: substringMatched || primaryMatchedCount > 0,
        synonymMatchedCount,
      })
    }
  }

  const anyDirectMatch = scoredHits.some((h) => h.hasDirectMatch)
  const filteredHits =
    queryTokens.length <= 1 && anyDirectMatch
      ? scoredHits.filter((h) => h.hasDirectMatch || h.synonymMatchedCount >= 2)
      : scoredHits

  filteredHits.sort(
    (a, b) => b.score - a.score || a.doc.candidate.name.localeCompare(b.doc.candidate.name),
  )

  const matches: SemanticToolSearchHit[] = filteredHits.slice(0, limit).map(({ doc, score, matchedTerms }) => {
    const cand = doc.candidate
    const reqArgsSnippet = doc.params.requiredParams.map((p) => `${p}: ...`).join(', ')
    const isBridgedRemote = cand.source === 'bridge' && cand.bridgeServer && !cand.bridgeServer.nativeMounted
    const callHint = isBridgedRemote
      ? `mcp_bridge_call({ serverId: "${cand.bridgeServer!.id}", toolName: "${cand.bridgeServer!.remoteToolName}", arguments: { ... } })`
      : `${cand.name}({ ${reqArgsSnippet} })`
    const gatewayDispatchHint = isBridgedRemote
      ? `tool_dispatch({ tool: "mcp_bridge_call", args: { serverId: "${cand.bridgeServer!.id}", toolName: "${cand.bridgeServer!.remoteToolName}", arguments: {} } })`
      : `tool_dispatch({ tool: "${cand.name}", args: { ${reqArgsSnippet} } })`

    return {
      tool: cand.name,
      group: cand.group,
      source: cand.source === 'bridge' ? 'bridge' : 'builtin',
      title: cand.title,
      description: cand.description.slice(0, 260),
      annotations: doc.annotations,
      requiredParams: doc.params.requiredParams,
      optionalParams: doc.params.optionalParams.slice(0, 8),
      matchedTerms,
      relevanceScore: score,
      callHint,
      gatewayDispatchHint,
      ...(cand.bridgeServer ? { bridgeServer: cand.bridgeServer } : {}),
      ...(options.includeSchema && cand.inputSchema ? { inputSchema: cand.inputSchema } : {}),
    }
  })

  return {
    total: scoredHits.length,
    returned: matches.length,
    ttlMs: 60_000,
    queryTokens,
    expandedSynonyms,
    matches,
  }
}

export const STANDARD_AGENT_DISCOVERY_BENCHMARK_CASES: ReadonlyArray<{
  id: string
  intentQuery: string
  expectedTools: string[]
}> = [
  {
    id: 'tx_rollback',
    intentQuery: 'rollback file transaction after failed edit',
    expectedTools: ['mcp_booster_tx_rollback', 'mcp_booster_tx_begin'],
  },
  {
    id: 'vram_trend_pl',
    intentQuery: 'trend historycznego zużycia pamięci vram gpu',
    expectedTools: ['dojo_hardware_resource_monitor'],
  },
  {
    id: 'sqlite_schema_pl',
    intentQuery: 'zapytanie sql oraz schemat tabeli w bazie sqlite',
    expectedTools: ['db_query', 'db_schema', 'db_list'],
  },
  {
    id: 'fuzzy_code_patch',
    intentQuery: 'apply fuzzy code patch ignoring indentation drift',
    expectedTools: ['agent_efficiency_fuzzy_patch', 'fs_edit'],
  },
  {
    id: 'symbol_outline',
    intentQuery: 'compress typescript file to ast symbol signatures',
    expectedTools: ['agent_efficiency_symbol_skeleton'],
  },
  {
    id: 'multiagent_lease',
    intentQuery: 'dzierżawa ścieżek zapisu i blokada semantyczna w zespole',
    expectedTools: ['orchestrator_claim_paths', 'agent_semantic_lock_acquire'],
  },
  {
    id: 'repo_secret_scan',
    intentQuery: 'skan wycieków kluczy api i sekretów w repozytorium git',
    expectedTools: ['verify_repo_secrets_hygiene', 'verify_security_static'],
  },
  {
    id: 'browser_a11y_e2e',
    intentQuery: 'test dostępności wcag i konsoli w przeglądarce chromium',
    expectedTools: ['verify_accessibility', 'verify_ui_browser_e2e'],
  },
  {
    id: 'ed25519_snapshot',
    intentQuery: 'utwórz podpisany kryptograficznie punkt kontrolny migawki',
    expectedTools: ['snapshot_create', 'snapshot_verify', 'snapshot_restore'],
  },
  {
    id: 'handoff_capsule',
    intentQuery: 'przekaż kontekst sesji i blokady innemu agentowi',
    expectedTools: ['agent_handoff_capsule_create', 'orchestrator_handoff', 'handover_save'],
  },
  {
    id: 'finops_cost_forecast',
    intentQuery: 'prognoza przyszłych kosztów tokenów usd i budżet projektu',
    expectedTools: ['cost_predictor_forecast', 'cost_attribution_report', 'roi_budget_guard'],
  },
  {
    id: 'overflow_artifact_grep',
    intentQuery: 'przeszukaj przelany duży wynik narzędzia w artefaktach',
    expectedTools: ['artifact_grep', 'artifact_read'],
  },
]

/**
 * Evaluates empirical Recall@5 and MRR of legacy contiguous-substring matching
 * versus the BM25F + Bilingual Intent Semantic Tool Retriever on the live catalog.
 */
export function evaluateToolDiscoveryBenchmark(
  candidates: SemanticCatalogToolCandidate[],
): DiscoveryBenchmarkReport {
  const availableNames = new Set(candidates.map((c) => c.name))
  const activeCases = STANDARD_AGENT_DISCOVERY_BENCHMARK_CASES.filter((c) =>
    c.expectedTools.some((t) => availableNames.has(t)),
  )

  const results: DiscoveryBenchmarkCaseResult[] = []
  let legacyHits = 0
  let semanticHits = 0
  let reciprocalRankSum = 0

  for (const bench of activeCases) {
    const qLower = bench.intentQuery.trim().toLowerCase()
    const expectedSet = new Set(bench.expectedTools)

    // 1. Legacy contiguous substring matcher (exact reproduction of v1 behavior)
    const legacyScored: Array<{ name: string; score: number }> = []
    for (const cand of candidates) {
      const params = extractSchemaParameters(cand.inputSchema)
      const hay = `${cand.name} ${cand.group} ${cand.title} ${cand.description} ${params.allParamsText}`.toLowerCase()
      if (!hay.includes(qLower)) continue
      const score =
        cand.name.toLowerCase() === qLower
          ? 100
          : cand.name.toLowerCase().includes(qLower)
            ? 50
            : cand.group.toLowerCase().includes(qLower)
              ? 30
              : 10
      legacyScored.push({ name: cand.name, score })
    }
    legacyScored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    const legacyTop5 = legacyScored.slice(0, 5).map((x) => x.name)
    const legacyHitAt5 = legacyTop5.some((t) => expectedSet.has(t))
    if (legacyHitAt5) legacyHits += 1

    // 2. New BM25F + Bilingual Intent Semantic Retriever
    const semRes = runSemanticToolSearch(candidates, {
      query: bench.intentQuery,
      limit: 10,
    })
    const semanticTop5 = semRes.matches.slice(0, 5).map((m) => m.tool)
    const semanticHitAt5 = semanticTop5.some((t) => expectedSet.has(t))
    if (semanticHitAt5) semanticHits += 1

    let firstRank: number | null = null
    for (let idx = 0; idx < semRes.matches.length; idx++) {
      if (expectedSet.has(semRes.matches[idx]!.tool)) {
        firstRank = idx + 1
        break
      }
    }
    if (firstRank !== null) {
      reciprocalRankSum += 1 / firstRank
    }

    results.push({
      id: bench.id,
      intentQuery: bench.intentQuery,
      expectedTools: bench.expectedTools.filter((t) => availableNames.has(t)),
      legacySubstringTop5: legacyTop5,
      semanticBm25Top5: semanticTop5,
      legacyHitAt5,
      semanticHitAt5,
      semanticRank: firstRank,
    })
  }

  const total = Math.max(1, results.length)
  const legacyRecallAt5Pct = Math.round((legacyHits / total) * 1000) / 10
  const semanticRecallAt5Pct = Math.round((semanticHits / total) * 1000) / 10
  const recallLiftPctPoints = Math.round((semanticRecallAt5Pct - legacyRecallAt5Pct) * 10) / 10
  const semanticMrr = Math.round((reciprocalRankSum / total) * 1000) / 1000

  return {
    evaluatedCases: results.length,
    legacyRecallAt5Pct,
    semanticRecallAt5Pct,
    recallLiftPctPoints,
    semanticMrr,
    cases: results,
  }
}

export function buildGroupLookupMap(): Map<string, string> {
  const map = new Map<string, string>()
  for (const g of TOOL_GROUPS) {
    for (const t of g.tools) map.set(t, g.group)
  }
  return map
}
