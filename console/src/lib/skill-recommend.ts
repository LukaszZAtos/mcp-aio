/**
 * R206 (L7): pure skill recommender shared by the console bundle and the MCP
 * server. It has no Node imports, so Vite can bundle it for the browser while
 * `agent-env-mcp-server/src/lib/skill-vectors.ts` re-exports the same code.
 */
export interface SkillVectorRecord {
  slug: string
  name: string
  description: string
  instructions: string
}

const VECTOR_DIM = 1024

/**
 * Bilingual (PL/EN) domain concept clusters so intent queries like
 * "schema rollback safety sql tables" or "bezpieczny audyt repozytorium"
 * map into shared semantic dimensions even without exact keyword overlap.
 */
// i18n-data: Polish intent stems are matched against task text and never sent to the agent.
const INTENT_CONCEPT_CLUSTERS: Record<string, string[]> = {
  database_query: ['query', 'queries', 'zapytan', 'indeks', 'index', 'explain'],
  backup_restore: ['backup', 'restore', 'przywroc', 'odtworz', 'zapasow'],
  test_coverage: ['coverage', 'pokryc', 'untested', 'nieprzetestowan'],
  test_stability: ['flaky', 'intermittent', 'niestabiln', 'sporadyczn'],
  visual_contrast: ['contrast', 'kontrast', 'wcag', 'foreground'],
  keyboard_navigation: ['keyboard', 'klawiatur', 'focus', 'fokus', 'tabulator'],
  incident_response: ['incident', 'incydent', 'awari', 'outage', 'postmortem'],
  releases: ['release', 'wydan', 'changelog'],
  credentials: ['secret', 'sekret', 'credential', 'redact', 'maskow', 'anonimiz'],
  permissions: ['permission', 'uprawnien', 'privilege', 'przywilej', 'rbac'],
  caching: ['cache', 'podreczn', 'buforow', 'caching'],
  webhook_delivery: ['webhook', 'idempoten'],
  monitoring: ['alert', 'alarm', 'monitoring', 'metryk', 'metric'],
  containers: ['kontener', 'container', 'docker', 'kubernetes'],
  localization: ['translation', 'tlumacz', 'lokalizacj', 'localization', 'i18n'],
  security_audit: [
    'security',
    'audit',
    'bezpieczen',
    'audyt',
    'secret',
    'sekret',
    'token',
    'auth',
    'policy',
    'polityk',
    'guard',
    'straznik',
    'safe',
    'bezpieczn',
    'permission',
    'uprawnien',
    'redact',
    'vulnerability',
    'podatnosc',
    'approval',
    'zgod',
    'compliance',
    'review',
  ],
  database_sql: [
    'sql',
    'sqlite',
    'database',
    'baza',
    'danych',
    'table',
    'tabel',
    'schema',
    'schemat',
    'migration',
    'migracj',
    'rollback',
    'cofniec',
    'query',
    'zapytan',
    'index',
    'indeks',
    'postgres',
    'transaction',
    'transakcj',
    'backup',
    'kopia',
  ],
  documentation: ['documentation', 'docs', 'doc', 'dokumentac', 'coauthor', 'readme', 'proposal', 'specification', 'specyfikac', 'podrecznik'],
  orchestration: ['orchestrat', 'orkiestr', 'delegat', 'delegow', 'subagent', 'koordynac', 'rownolegl'],
  sandbox: ['sandbox', 'piaskownic', 'izolowan'],
  workspace: ['workspace', 'repozytor', 'repository', 'codebase', 'struktur'],
  mcp_setup: ['aio', 'konfigurac', 'skonfigur', 'configure', 'setup', 'connect', 'podlacz'],
  frontend_ui: [
    'interfejs', 'interface', 'landing', 'witryn', 'internetow', 'responsyw', 'typography', 'typografi',
    'frontend',
    'ui',
    'ux',
    'react',
    'css',
    'tailwind',
    'a11y',
    'accessibility',
    'dostepnosc',
    'component',
    'komponent',
    'layout',
    'uklad',
    'chart',
    'wykres',
    'd3',
    'svg',
    'browser',
    'przegladark',
    'dom',
    'screenshot',
    'zrzut',
    'aria',
    'contrast',
    'kontrast',
    'responsive',
  ],
  git_repo: [
    'git',
    'repo',
    'repository',
    'repozytorium',
    'branch',
    'galaz',
    'commit',
    'diff',
    'merge',
    'pull',
    'push',
    'pr',
    'codebase',
    'kod',
    'source',
    'zrodlo',
    'changelog',
    'release',
    'wydan',
  ],
  testing_eval: [
    'test',
    'eval',
    'benchmark',
    'assert',
    'asercj',
    'verify',
    'weryfikacj',
    'qa',
    'regression',
    'regresj',
    'coverage',
    'pokryc',
    'lint',
    'typecheck',
    'ci',
    'pipeline',
    'checklist',
  ],
  performance_profiling: [
    'profile',
    'profiler',
    'optimiz',
    'optymaliz',
    'perf',
    'wydajnosc',
    'latency',
    'opoznien',
    'token',
    'cost',
    'koszt',
    'cache',
    'dedup',
    'duplikat',
    'redundant',
    'nadmiar',
    'bottleneck',
    'waskie',
    'gardlo',
    'retry',
    'ponowien',
    'loop',
    'petl',
    'refactor',
    'refaktoryz',
  ],
  memory_knowledge: [
    'memory',
    'pamiec',
    'graph',
    'graf',
    'knowledge',
    'wiedz',
    'note',
    'notatk',
    'fact',
    'fakt',
    'handover',
    'przekazan',
    'summary',
    'podsumowan',
    'context',
    'kontekst',
    'rag',
    'search',
    'szukaj',
    'wyszuk',
    'semantic',
    'semantyczn',
    'vector',
    'wektor',
  ],
  deploy_ops: [
    'deploy',
    'wdrozen',
    'cloudflare',
    'pages',
    'worker',
    'app',
    'aplikacj',
    'server',
    'serwer',
    'process',
    'proces',
    'cron',
    'webhook',
    'automat',
    'schedule',
    'harmonogram',
    'monitor',
    'health',
    'zdrow',
    'uptime',
    'incident',
    'incydent',
    'log',
    'trace',
    'slad',
  ],
  web_http: [
    'http',
    'api',
    'rest',
    'endpoint',
    'fetch',
    'scrape',
    'web',
    'url',
    'request',
    'zadani',
    'integration',
    'integracj',
    'bridge',
    'most',
    'client',
    'klient',
    'proxy',
  ],
}

// Require both the object and the operation. For example, a request to
// rotate an image should not trigger a file compression procedure.
const SHEET_TERMS = ['spreadsheet', 'worksheet', 'workbook', 'excel', 'arkusz', 'skoroszyt', 'xlsx']
const PROCEDURES: Record<string, [string[], string[]]> = {
  backup_creation: [
    ['backup', 'snapshot', 'zapasow'],
    ['create', 'creation', 'make', 'utworz', 'wykonaj', 'zrob'],
  ],
  backup_verification: [
    ['backup', 'snapshot', 'kopi', 'zapasow'],
    ['verify', 'verification', 'validate', 'check', 'sprawdz', 'zweryfik', 'weryfik'],
  ],
  database_recovery: [
    ['backup', 'snapshot', 'database', 'postgres', 'kopi', 'zapasow'],
    ['restore', 'recovery', 'recover', 'odtworz', 'przywroc'],
  ],
  credential_redaction: [
    ['secret', 'sekret', 'credential', 'password', 'hasl', 'token'],
    ['redact', 'mask', 'zamask', 'ukryj', 'anonimiz', 'zanonimiz'],
  ],
  log_compression: [
    ['log', 'logs', 'logi', 'logow', 'dziennik'],
    ['compress', 'kompres', 'skompres'],
  ],
  intermittent_test: [
    ['test', 'spec'],
    ['flaky', 'intermittent', 'niestabiln', 'sporadyczn', 'czasem'],
  ],
  certificate_renewal: [
    ['certificat', 'certyfikat', 'tls', 'ssl'],
    ['renew', 'odnow', 'wygas', 'expir', 'przedluz'],
  ],
  image_compression: [
    ['image', 'photo', 'obraz', 'zdjec', 'jpeg', 'jpg', 'png', 'webp'],
    ['compress', 'kompres', 'skompres', 'zmniejsz', 'reduce', 'shrink'],
  ],
  spreadsheet_export: [
    SHEET_TERMS,
    ['eksport', 'wyeksport', 'export'],
  ],
  spreadsheet_import: [
    SHEET_TERMS,
    ['import', 'zaimport', 'wczytaj'],
  ],
  audio_transcription: [
    ['audio', 'recording', 'meeting', 'nagran', 'spotkan'],
    ['transcri', 'transkry', 'przepisz', 'spisz'],
  ],
  mail_filtering: [
    ['mail', 'email', 'inbox', 'poczt', 'wiadomos'],
    ['sort', 'posort', 'filtr', 'filter', 'regul', 'rules'],
  ],
  version_summary: [
    ['wersj', 'version', 'wydan', 'release', 'changelog'],
    ['zmian', 'changes', 'changelog', 'notes', 'opis'],
  ],
}

const CONCEPT_LABEL_PL: Record<string, string> = {
  backup_creation: 'backup creation',
  backup_verification: 'backup checksum verification',
  database_recovery: 'database recovery',
  credential_redaction: 'credential redaction',
  log_compression: 'log compression',
  intermittent_test: 'intermittent test failures',
  certificate_renewal: 'certificate renewal',
  image_compression: 'image compression',
  spreadsheet_export: 'spreadsheet export',
  spreadsheet_import: 'spreadsheet import',
  audio_transcription: 'audio transcription',
  mail_filtering: 'mail filtering',
  version_summary: 'release summary',
  database_query: 'SQL queries and indexes',
  backup_restore: 'backup and restore',
  test_coverage: 'test coverage',
  test_stability: 'test stability',
  visual_contrast: 'visual contrast',
  keyboard_navigation: 'keyboard navigation',
  incident_response: 'incident response',
  releases: 'release notes',
  credentials: 'credential handling',
  permissions: 'permissions',
  caching: 'caching',
  webhook_delivery: 'webhook delivery',
  monitoring: 'monitoring',
  containers: 'containers',
  localization: 'localization',
  security_audit: 'security and audit',
  database_sql: 'databases and SQL migrations',
  documentation: 'documentation and writing',
  orchestration: 'multi-agent coordination',
  sandbox: 'sandbox',
  workspace: 'workspace and repository',
  mcp_setup: 'configuration and setup',
  frontend_ui: 'UI and accessibility',
  git_repo: 'repository and Git',
  testing_eval: 'testy i ewaluacja',
  performance_profiling: 'performance and optimization',
  memory_knowledge: 'memory and knowledge graph',
  deploy_ops: 'deployments and operations',
  web_http: 'API, HTTP i integracje',
}

function normalizePolish(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0142/g, 'l')
    .replace(/[^a-z0-9_\-/\s]/g, ' ')
}

function tokenize(input: string): string[] {
  return normalizePolish(input)
    .split(/[\s/_-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
}

function fnv1aHash(str: string): number {
  let hash = 2166136261
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function addFeature(vec: Float64Array, feature: string, weight: number): void {
  const h1 = fnv1aHash(feature)
  const idx = h1 % VECTOR_DIM
  // The bucket already fixes the low bit. Use a separate bit for the sign.
  const sign = (h1 >>> 31) === 0 ? 1 : -1
  vec[idx] += sign * weight
}

// A report is not a repo, and restore/restart are not REST operations.
function matchesStem(token: string, stem: string): boolean {
  // A checksum is an object. Mentioning it alone is not a request to check it.
  if (stem === 'check') return /^(check|checks|checking|checked)$/.test(token)
  if (stem === 'repo') return token === 'repo' || token === 'repos'
  if (stem === 'rest') return token === 'rest' || token === 'restful'
  return token === stem || (stem.length >= 4 && token.startsWith(stem))
}

function mentionsChecksum(tokens: string[]): boolean {
  return /\b(?:checksums?|sum[aey] kontroln[aey])\b/.test(tokens.join(' '))
}

export function extractConcepts(text: string): string[] {
  const tokens = tokenize(text)
  const found = new Set<string>()
  for (const [concept, stems] of Object.entries(INTENT_CONCEPT_CLUSTERS)) {
    for (const tok of tokens) {
      if (stems.some(stem => matchesStem(tok, stem))) {
        found.add(concept)
        break
      }
    }
  }
  // Infer the direction only when a conversion verb and a destination
  // connect both formats. File names alone also occur in read-only tasks.
  const sheet = tokens.findIndex(t => SHEET_TERMS.some(stem => matchesStem(t, stem)))
  const csv = tokens.findIndex(t => t === 'csv' || t === 'comma')
  if (sheet >= 0 && csv >= 0 && tokens.some(t => /^(?:convert|konwert|przekonwert|zamien|save|zapisz)/.test(t))) {
    const between = tokens.slice(Math.min(sheet, csv) + 1, Math.max(sheet, csv))
    if (between.some(t => /^(?:to|into|as|na|do|jako)$/.test(t))) {
      found.add(sheet < csv ? 'spreadsheet_export' : 'spreadsheet_import')
    }
  }
  // Message filtering can also concern application logs. Require mail context.
  if ((tokens.includes('messages') && tokens.includes('sender') && tokens.some(t => /^(?:filter|sort)/.test(t))) ||
      (tokens.includes('move') && tokens.includes('inbox') && tokens.includes('folder'))) {
    found.add('mail_filtering')
  }
  const checksum = mentionsChecksum(tokens)
  for (const [concept, groups] of Object.entries(PROCEDURES)) {
    if (concept === 'backup_verification' && !checksum) continue
    if (groups.every(group => tokens.some(token => group.some(stem => matchesStem(token, stem))))) {
      found.add(concept)
    }
  }
  return [...found]
}

export function buildLocalSemanticVector(text: string): number[] {
  const vec = new Float64Array(VECTOR_DIM)
  const tokens = tokenize(text)
  const termCounts = new Map<string, number>()

  for (const tok of tokens) {
    termCounts.set(tok, (termCounts.get(tok) ?? 0) + 1)
  }

  // 1. Sublinear TF word features + stemmed prefixes + character 3-grams
  for (const [tok, count] of termCounts.entries()) {
    const tf = 1 + Math.log(count)
    addFeature(vec, `w:${tok}`, tf * 1.4)
    if (tok.length >= 4) {
      addFeature(vec, `p4:${tok.slice(0, 4)}`, tf * 0.9)
    }
    if (tok.length >= 5) {
      addFeature(vec, `p5:${tok.slice(0, 5)}`, tf * 0.7)
    }
    const padded = `_${tok}_`
    for (let i = 0; i <= padded.length - 3; i += 1) {
      addFeature(vec, `g3:${padded.slice(i, i + 3)}`, tf * 0.25)
    }
  }

  // 2. Word bigrams for multi-word intent phrases
  for (let i = 0; i < tokens.length - 1; i += 1) {
    addFeature(vec, `bi:${tokens[i]}_${tokens[i + 1]}`, 1.1)
  }

  // 3. Semantic intent concept clusters (heavily weighted so conceptual synonyms align)
  for (const [concept, stems] of Object.entries(INTENT_CONCEPT_CLUSTERS)) {
    let matches = 0
    for (const tok of tokens) {
      if (stems.some(stem => matchesStem(tok, stem))) {
        matches += 1
      }
    }
    if (matches > 0) {
      const weight = 2.4 * (1 + Math.log(matches))
      addFeature(vec, `concept:${concept}:a`, weight)
      addFeature(vec, `concept:${concept}:b`, weight * 0.85)
    }
  }

  // L2 normalize
  let normSq = 0
  for (let i = 0; i < VECTOR_DIM; i += 1) {
    normSq += vec[i] * vec[i]
  }
  const norm = Math.sqrt(normSq)
  if (norm === 0) return Array.from(vec)
  const out = new Array<number>(VECTOR_DIM)
  for (let i = 0; i < VECTOR_DIM; i += 1) {
    out[i] = vec[i] / norm
  }
  return out
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length)
  if (len === 0) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  if (denom === 0) return 0
  return Math.max(0, Math.min(1, dot / denom))
}

export interface LocalSkillMatch<S extends SkillVectorRecord = SkillVectorRecord> {
  skill: S
  similarity: number
  similarityPct: number
  matchedConcepts: string[]
  matchedTerms: string[]
  excerpt: string
}

export function buildSkillDocumentText(skill: SkillVectorRecord): string {
  return [
    skill.name,
    skill.name,
    skill.slug.replace(/-/g, ' '),
    skill.description,
    skill.description,
    skill.instructions.slice(0, 4000),
  ]
    .filter(Boolean)
    .join('\n')
}

export function buildSkillMatchReason(
  query: string,
  skill: SkillVectorRecord,
): { matchedConcepts: string[]; matchedTerms: string[]; excerpt: string } {
  const queryTerms = new Set(tokenize(query))
  const skillText = buildSkillDocumentText(skill)
  const skillTerms = new Set(tokenize(skillText))

  const matchedTerms = [...queryTerms].filter(
    (qt) => skillTerms.has(qt) || (qt.length >= 4 && [...skillTerms].some((st) => st.startsWith(qt.slice(0, 4)))),
  )

  const qConcepts = new Set(extractConcepts(query))
  const sConcepts = extractConcepts(skillText)
  const sharedConcepts = sConcepts.filter((c) => qConcepts.has(c)).map((c) => CONCEPT_LABEL_PL[c] ?? c)

  // Pick most relevant non-empty line from instructions or description
  const lines = skill.instructions
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .filter((l) => l.length > 15)
  let bestLine = skill.description || lines[0] || ''
  let bestOverlap = -1
  for (const line of lines.slice(0, 40)) {
    const lineTokens = tokenize(line)
    let overlap = 0
    for (const lt of lineTokens) {
      if (queryTerms.has(lt)) overlap += 2
      else if (lt.length >= 4 && [...queryTerms].some((qt) => qt.startsWith(lt.slice(0, 4)))) overlap += 1
    }
    if (overlap > bestOverlap) {
      bestOverlap = overlap
      bestLine = line
    }
  }

  return {
    matchedConcepts: sharedConcepts.slice(0, 4),
    matchedTerms: matchedTerms.slice(0, 6),
    excerpt: bestLine.slice(0, 220),
  }
}

// Keep single letters and version digits when matching explicit identifiers.
function identifier(value: string): string {
  return normalizePolish(value).split(/[\s/_-]+/).filter(Boolean).join(' ')
    .replace(/\bv (\d+)\b/g, 'v$1')
}

// Exact names are enough for search. For automatic selection, require the
// identifier itself or a request to apply it, not just a mention in prose.
function requestsSkill(query: string, slug: string): boolean {
  const phrase = ' ' + identifier(query) + ' '
  const needle = ' ' + identifier(slug) + ' '
  const question = /\?\s*$/.test(query)
  if (phrase === needle) return !question
  const i = phrase.indexOf(needle)
  if (i < 0 || phrase.indexOf(needle, i + 1) >= 0) return false
  const suffix = phrase.slice(i + needle.length)
  if (/^(?:or|albo|lub|czy)\b/.test(suffix)) return false
  const context = phrase.slice(Math.max(0, i - 120), i).trim()
  if (/^(?:skill|procedura|workflow)$/.test(context)) return !question
  const prefix = context
    .replace(/(?: the)? (?:skill|skilla|skillu|procedure|procedury|procedura|workflow)$/, '')
    .replace(/ the$/, '')
  const action = prefix.match(/\b(?:use|using|run|apply|invoke|start|with|via|uzyj|uruchom|zastosuj|wykonaj|skorzystaj z|za pomoca|przy pomocy|prosze (?:uzyc|uruchomic|zastosowac))$/)
  if (!action) return false
  // Quoting just the identifier is valid. A complete command inside a
  // quotation or inline code is an example, even with a polite prefix.
  const command = ' ' + context.slice(action.index) + needle
  const quotes = /"[^"]*"|«[^»«]*»|„[^”„“]*[”“]|“[^”“]*”|‘[^’‘]*’|`[^`]*`|'[^']*'/g
  for (const [span] of query.matchAll(quotes)) {
    if ((' ' + identifier(span) + ' ').includes(command)) return false
  }
  const before = prefix.slice(0, action.index).trimEnd()
  if (/\b(?:not|without|instead of|rather than|refrain from|stop|problem|issue|trouble|help|nie|bez|zamiast|problem z)$/.test(before)) return false
  // Questions addressed to the agent can still be direct requests.
  if (question && !/^(?:please|prosze|(?:can|could|would|will) you(?: please)?)$/.test(before)) return false
  if (/\b(?:i|we|they|you)(?: already| usually| often| sometimes| normally| still)?$/.test(before) &&
      !/\b(?:can|could|would|will) you$/.test(before)) return false
  if (/\bhow (?:to|(?:do|can|should) (?:i|we|you))$/.test(before)) return false
  return true
}

export function searchSkillsLocalVector<S extends SkillVectorRecord>(
  skills: S[],
  query: string,
  limit = 8,
  minSimilarity = 0.04,
): LocalSkillMatch<S>[] {
  const trimmed = query.trim()
  if (!trimmed || skills.length === 0) return []

  const qVec = buildLocalSemanticVector(trimmed)
  const scored: LocalSkillMatch<S>[] = []
  const ignored = new Set(['the','and','with','for','from','this','that','can','you','how','use','using','please','help','what','write','make','create','build','check','your','into','jest','jak','dla','czy','oraz','napisz','zrob','sprawdz','projektu','projekt','project','plik','file','agent','agenta','skill','mcp'])
  const terms = [...new Set(tokenize(trimmed).filter(t => t.length >= 3 && !ignored.has(t)))]
  const concepts = extractConcepts(trimmed)
  const phrase = identifier(trimmed)
  if (!phrase) return []
  // Keep the longest identifier at each occurrence. A nested slug
  // ("api" inside "api-client") is not a second explicit request.
  // Plain adjacent words ("rows in this sheet") can coincide with a
  // multi-part slug. Only a joined identifier, a request to use it or a
  // standalone phrase should override the semantic routing checks.
  const joined = new Set(normalizePolish(trimmed).split(/\s+/).filter(t => /[-_/]/.test(t)).map(identifier))
  const padded = ' ' + phrase + ' '
  const slugs = skills.map(skill => identifier(skill.slug))
  const spans: { start: number; end: number; slug: string; versioned: boolean }[] = []
  function record(slug: string, versioned: boolean) {
    if (!slug) return
    const needle = ' ' + slug + ' '
    for (let i = padded.indexOf(needle); i >= 0; i = padded.indexOf(needle, i + 1)) {
      spans.push({ start: i, end: i + slug.length, slug, versioned })
    }
  }
  for (const slug of new Set(slugs)) {
    if (slug === phrase || (slug.length >= 2 && !ignored.has(slug))) record(slug, false)
  }
  // Missing versions reserve their whole span as well, including the base.
  for (const base of new Set(slugs.map(slug => slug.replace(/ v\d+$/, '')))) {
    if (!base) continue
    const prefix = ' ' + base + ' v'
    for (let i = padded.indexOf(prefix); i >= 0; i = padded.indexOf(prefix, i + 1)) {
      const digits = padded.slice(i + prefix.length).match(/^\d+(?= )/)?.[0]
      if (!digits) continue
      const slug = base + ' v' + digits
      spans.push({ start: i, end: i + slug.length, slug, versioned: true })
    }
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end || Number(b.versioned) - Number(a.versioned))
  let end = -1
  const mentioned = new Set<string>()
  const installed = new Set(slugs)
  for (const span of spans) {
    if (span.end <= end) continue
    if (span.versioned && !installed.has(span.slug)) return []
    const prefix = phrase.slice(0, span.start).trimEnd()
    if (span.versioned || !span.slug.includes(' ') || span.slug === phrase || joined.has(span.slug) ||
        /\b(?:use|run|skill|uzyj|uruchom)$/.test(prefix)) mentioned.add(span.slug)
    end = span.end
  }

  for (const [index, skill] of skills.entries()) {
    const slug = slugs[index]
    const docText = buildSkillDocumentText(skill)
    const title = skill.slug + ' ' + skill.name
    const metadata = title + ' ' + skill.description
    const names = new Set(tokenize(title))
    const words = new Set(tokenize(metadata))
    const nameHits = terms.filter(t => names.has(t)).length
    const wordHits = terms.filter(t => words.has(t)).length
    const nameConcepts = extractConcepts(title).filter(c => concepts.includes(c))
    const available = extractConcepts(metadata)
    const metaConcepts = available.filter(c => concepts.includes(c))
    const procedure = metaConcepts.some(c => Object.hasOwn(PROCEDURES, c))
    const explicit = mentioned.has(slug)
    // A random projection collision alone is never evidence of relevance.
    if (!explicit && !nameHits && !nameConcepts.length && !metaConcepts.length && !wordHits) continue
    const cosine = Math.max(0, cosineSimilarity(qVec, buildLocalSemanticVector(docText)))
    // Shared domain terms can saturate both scores. Reserve the top
    // confidence band for a matching operation when the query specifies one.
    const mismatch = !procedure && concepts.some(c => Object.hasOwn(PROCEDURES, c)) &&
      available.some(c => Object.hasOwn(PROCEDURES, c))
    const similarity = explicit ? 1 : Math.min(mismatch ? 0.85 : 0.99,
      (procedure ? 0.24 : 0) + cosine * 0.35 + Math.min(0.48, nameHits * 0.24) + Math.min(0.24, wordHits * 0.08) +
      Math.min(0.42, nameConcepts.length * 0.21) + Math.min(0.2, metaConcepts.length * 0.1))

    if (similarity < Math.max(minSimilarity, 0.18)) continue
    const reason = buildSkillMatchReason(trimmed, skill)
    scored.push({
      skill,
      similarity: Number(similarity.toFixed(4)),
      similarityPct: Math.round(similarity * 100),
      matchedConcepts: reason.matchedConcepts,
      matchedTerms: reason.matchedTerms,
      excerpt: reason.excerpt,
    })
  }

  return scored.sort((a, b) => b.similarity - a.similarity).slice(0, Math.max(1, Math.min(limit, 30)))
  // i18n-data-end
}

// Automatic routing is stricter than browsing. An ambiguous query should not
// silently select a procedure, even if it happens to rank first.
export function recommendSkill<S extends SkillVectorRecord>(skills: S[], query: string): LocalSkillMatch<S> | null {
  // Negative instructions may mention a skill by its exact slug.
  const normalized = normalizePolish(query).replace(/\s+/g, ' ')
  if (/\b(?:do not|don t|never|avoid)\b/.test(normalized)) return null
  if (/\bnie (?:sortuj|posortuj|filtruj|eksportuj|wyeksportuj|importuj|zaimportuj|wczytuj|wczytaj|zapisuj|zapisz|zamien|konwertuj)\b/.test(normalized)) return null
  if (/\bnie (?:sprawdzaj|sprawdz|weryfikuj|zweryfikuj|wykonuj|wykonaj|rob|zrob|utworz|uzywaj|uzyj|uruchamiaj|uruchom|przywracaj|przywroc|tworz|odtwarzaj)\b/.test(normalized)) return null
  const ranked = searchSkillsLocalVector(skills, query, 30)
  // Only an explicit identifier scores 1. Two named skills still require a choice.
  if (ranked[0]?.similarity === 1) {
    if (ranked[1]?.similarity === 1 || !requestsSkill(query, ranked[0].skill.slug)) return null
    return ranked[0]
  }
  // The missing alternative may not be installed. A single result is
  // still not permission to choose between two requested procedures.
  const requested = new Set(extractConcepts(query).filter(c => Object.hasOwn(PROCEDURES, c)))
  if (requested.size > 1) return null
  // Creating a checksum of an existing backup must not start a new backup.
  if (requested.has('backup_creation') && mentionsChecksum(tokenize(query))) return null
  // Search can surface a related operation first because its title contains
  // more domain words. Compare compatible procedures before applying the
  // ambiguity margin. Keep generic contenders in the comparison.
  const candidates = ranked.map(match => {
    const operations = extractConcepts(match.skill.name + ' ' + match.skill.description)
      .filter(c => Object.hasOwn(PROCEDURES, c))
    return { match, generic: !operations.length, compatible: operations.some(c => requested.has(c)) }
  })
  const eligible = candidates.some(item => item.compatible)
    ? candidates.filter(item => item.compatible || item.generic)
    : candidates
  const best = eligible[0]
  if (!best) return null
  // Only an operation match may displace the original first choice.
  if (!best.compatible && (!best.generic || best !== candidates[0])) return null
  const first = best.match
  const second = eligible[1]?.match
  if (first.similarity < 0.32 || (second && first.similarity - second.similarity < 0.08)) return null
  // A shared domain is not a choice between procedures. Repetition of the
  // same word in a title can otherwise outweigh the ambiguity margin.
  if (second && first.matchedConcepts.length &&
      first.matchedConcepts.every(c => second.matchedConcepts.includes(c))) {
    const metadata = (s: S) => new Set(tokenize(s.slug + ' ' + s.name + ' ' + s.description))
    const winner = metadata(first.skill)
    const runner = metadata(second.skill)
    if (!tokenize(query).some(t => t.length >= 3 && winner.has(t) && !runner.has(t))) return null
  }
  return first
}
