import type { Config } from '../config.js'
import { InferenceProviderStore } from './inference.js'
import { SecretStore } from './secrets.js'
import { RAG_QUERY_STOPWORDS, ragQueryTermVariants } from './rag-lexicon.js'

/**
 * R406 / R408: embedding layer for hybrid memory search.
 *
 * Two implementations sit behind one interface:
 * - LocalRagEmbedder: built in, deterministic, no dependency, no network and
 *   no key. It hashes character n-grams, words and optional word bigrams into
 *   a fixed dimension. Query embedding can add bilingual glossary variants
 *   (query/document asymmetry) so Polish queries match English notes and the
 *   reverse. It is still WEAK on meaning: it has no learned concepts or
 *   synonyms outside the small built-in glossary, and no context.
 * - RemoteRagEmbedder: optional, off by default. It calls the owner's own AI
 *   provider when configured (AGENT_ENV_RAG_EMBEDDINGS=remote).
 */

/** Fixed vector dimension of the R406 built-in local embedder. */
export const RAG_LOCAL_EMBED_DIM = 64
/** R408: default vector dimension for the refined local embedder (profile combined). */
export const RAG_LOCAL_EMBED_DIM_V2 = 128
/** Algorithm name recorded in the vector index metadata. */
export const RAG_LOCAL_EMBED_ALGORITHM = 'hashed-char3-word-v1'
/** Model name recorded in the vector index metadata for the local embedder. */
export const RAG_LOCAL_EMBED_MODEL = 'mcp-aio/local-hash-v1'
/** R408: algorithm and model names for the refined local profiles. */
export const RAG_LOCAL_EMBED_ALGORITHM_V2 = 'hashed-char3-word-bigram-glossary-v2'
export const RAG_LOCAL_EMBED_MODEL_V2 = 'mcp-aio/local-hash-v2'
/** Character n-gram length used by the local embedder. */
export const RAG_LOCAL_EMBED_CHAR_NGRAM = 3
/** Weight of one word-level projection in the local embedder. */
export const RAG_LOCAL_EMBED_WORD_WEIGHT = 1
/** Weight of one adjacent word bigram projection (R408). */
export const RAG_LOCAL_EMBED_BIGRAM_WEIGHT = 0.5
/** Weight of one character n-gram projection in the local embedder. */
export const RAG_LOCAL_EMBED_CHAR_WEIGHT = 0.35
/** Weight of a bilingual query expansion term (R408). */
export const RAG_LOCAL_EMBED_EXPANSION_WEIGHT = 0.9
/** Weight of a lexicon synonym/plural query variant (R408). */
export const RAG_LOCAL_EMBED_VARIANT_WEIGHT = 0.6
/** Metadata version written with every vector index. */
export const RAG_EMBED_VERSION = 1
/** Default batch size for embedding during index writes. */
export const RAG_EMBED_BATCH = 64
/** Default local profile after R408 dev-set measurement. */
export type LocalRagProfile = 'v1' | 'bigram' | 'glossary' | 'combined'
/** Vector storage encoding. */
export type RagVectorQuantization = 'float' | 'int8'

export interface LocalRagEmbedderOptions {
  profile?: LocalRagProfile
  /** int8 stores one signed byte per dimension (R408). Default: int8. */
  quantization?: RagVectorQuantization
  /** Vector length (R408); default 64 as in R406. */
  dimension?: number
}

export type RagEmbeddingMode = 'local' | 'remote' | 'off'

export interface RagEmbedder {
  /** Stable model name stored with the index. */
  readonly model: string
  /** Vector length; 0 until a remote provider reveals it. */
  readonly dimension: number
  /** Algorithm name stored with the index. */
  readonly algorithm: string
  /** Version stored with the index. */
  readonly version: number
  /** Storage encoding written with the index (R408). */
  readonly quantization?: RagVectorQuantization
  /** Embed texts in order. The result has the same length as the input. */
  embed(texts: string[]): Promise<number[][]>
  /** Optional synchronous path for local embedders (no await on search). */
  embedSync?(texts: string[]): number[][]
  /** Optional query-side embedding with asymmetry (R408). */
  embedQuerySync?(query: string): number[]
}

function fnv1a(text: string, seed: number): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function addProjection(vector: Float32Array, bucketSeed: number, text: string, weight: number): void {
  const hash = fnv1a(text, bucketSeed)
  const bucket = hash % vector.length
  const sign = (hash & 0x80000000) !== 0 ? -1 : 1
  vector[bucket] = vector[bucket]! + sign * weight
}

/** Fold Polish diacritics to ASCII for glossary lookup only. */
function foldTerm(term: string): string {
  return term
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0142/g, 'l')
    .replace(/\u0141/g, 'L')
    .toLowerCase()
}

// R408: small domain glossary for query-side bilingual expansion. Keys are
// folded (no Polish diacritics needed); values are English terms. This is
// general repository vocabulary, not tied to a question, path or id. The
// reverse English-to-Polish map is derived from the same pairs.
// i18n-data: folded bilingual glossary data matched against query tokens only.
const PL_EN_GLOSSARY: Array<[string, string]> = [
  ['aktualizacje', 'update'], ['aktualizacji', 'update'], ['aktualizacja', 'update'],
  ['aktualizowanie', 'update'], ['automatyczne', 'automatic'], ['automatycznych', 'automatic'],
  ['automatyczna', 'automatic'], ['interwal', 'interval'], ['interwalu', 'interval'],
  ['wylaczyc', 'disable'], ['wylaczenie', 'disable'], ['wylacz', 'disable'],
  ['wlaczyc', 'enable'], ['wlaczenie', 'enable'], ['wlacz', 'enable'],
  ['zgody', 'consent'], ['zgode', 'consent'], ['zgod', 'consent'], ['zgoda', 'consent'],
  ['zatwierdzic', 'approve'], ['zatwierdza', 'approve'], ['zatwierdzenie', 'approve'],
  ['odrzucic', 'reject'], ['odrzuca', 'reject'], ['odrzucenie', 'reject'],
  ['incydent', 'incident'], ['incydentu', 'incident'], ['incydenty', 'incident'],
  ['lancucha', 'chain'], ['lancuch', 'chain'], ['dostaw', 'supply'], ['dostawy', 'supply'],
  ['reakcji', 'response'], ['reakcja', 'response'], ['odpowiedz', 'response'],
  ['krok', 'step'], ['kroki', 'step'], ['krokow', 'step'], ['nastepny', 'next'], ['nastepnego', 'next'],
  ['karta', 'card'], ['karty', 'card'], ['katalog', 'catalog'], ['katalogu', 'catalog'],
  ['plan', 'plan'], ['planu', 'plan'], ['priorytet', 'priority'], ['priorytety', 'priority'],
  ['priorytetow', 'priority'], ['luka', 'gap'], ['luki', 'gap'], ['luk', 'gap'],
  ['wersja', 'version'], ['wersji', 'version'], ['wersje', 'version'],
  ['przewodnik', 'guide'], ['naprawic', 'repair'], ['naprawa', 'repair'],
  ['uszkodzony', 'broken'], ['uszkodzone', 'broken'], ['uszkodzonych', 'broken'],
  ['test', 'test'], ['testy', 'test'], ['testow', 'test'], ['testowanie', 'test'],
  ['dziennik', 'log'], ['dzienniki', 'log'], ['logi', 'log'], ['logow', 'log'],
  ['konsola', 'console'], ['konsoli', 'console'], ['konsole', 'console'],
  ['restart', 'restart'], ['restarcie', 'restart'], ['restartu', 'restart'],
  ['maszyna', 'machine'], ['maszyny', 'machine'], ['maszynie', 'machine'],
  ['uruchomienie', 'start'], ['uruchomic', 'run'], ['uruchom', 'run'],
  ['skaner', 'scanner'], ['skanera', 'scanner'], ['skanowanie', 'scan'],
  ['wstrzykniecie', 'injection'], ['wstrzykniec', 'injection'], ['wstrzykniecia', 'injection'],
  ['niezaufanej', 'untrusted'], ['niezaufana', 'untrusted'], ['niezaufanym', 'untrusted'],
  ['tresc', 'content'], ['tresci', 'content'], ['zawartosc', 'content'],
  ['limit', 'limit'], ['limity', 'limit'], ['limitow', 'limit'],
  ['rozmiar', 'size'], ['rozmiaru', 'size'], ['rozmiary', 'size'],
  ['skompresowanych', 'compressed'], ['skompresowane', 'compressed'], ['kompresja', 'compression'],
  ['cialo', 'body'], ['ciala', 'body'], ['cial', 'body'],
  ['zadanie', 'request'], ['zadania', 'request'], ['zadan', 'request'], ['zadaniom', 'request'],
  ['notatka', 'note'], ['notatki', 'note'], ['notatek', 'note'],
  ['pamiec', 'memory'], ['pamieci', 'memory'], ['pamiatka', 'memory'],
  ['wyeksportowac', 'export'], ['eksport', 'export'], ['eksportu', 'export'],
  ['wypchniecie', 'push'], ['wypchnieciem', 'push'], ['wypchnac', 'push'],
  ['wyszukac', 'search'], ['wyszukiwanie', 'search'], ['szukaj', 'search'],
  ['narzedzie', 'tool'], ['narzedzia', 'tool'], ['narzedzi', 'tool'],
  ['skrocic', 'short'], ['skrocenie', 'short'], ['odpowiedz_katalogu', 'reply'],
  ['odpowiedzi', 'reply'], ['kwarantanna', 'quarantine'], ['kwarantanny', 'quarantine'],
  ['plik', 'file'], ['pliki', 'file'], ['plikow', 'file'], ['pliku', 'file'],
  ['stan', 'state'], ['stanu', 'state'], ['stanow', 'state'],
  ['pakowanie', 'packing'], ['pakowania', 'packing'], ['pakiet', 'pack'],
  ['kontekst', 'context'], ['kontekstu', 'context'], ['konteksty', 'context'],
  ['ocenia', 'rate'], ['ocenic', 'rate'], ['ocena', 'rating'],
  ['wybiera', 'choose'], ['wybrac', 'choose'], ['wybor', 'choice'],
  ['fragment', 'fragment'], ['fragmenty', 'fragment'], ['fragmentow', 'fragment'],
  ['wykryc', 'detect'], ['wykrywanie', 'detect'], ['detekcja', 'detect'],
  ['instrukcja', 'instruction'], ['instrukcji', 'instruction'], ['instrukcje', 'instruction'],
  ['blad', 'error'], ['bledu', 'error'], ['bledow', 'error'], ['bledy', 'error'],
  ['serwer', 'server'], ['serwera', 'server'], ['opis', 'description'], ['opisu', 'description'],
  ['zapisane', 'saved'], ['zapisac', 'save'], ['zapisz', 'save'], ['zapisywanie', 'save'],
  ['opisano', 'describe'], ['opisany', 'describe'], ['przechowywana', 'stored'],
  ['przechowywanie', 'storage'], ['skrocona', 'short'], ['krotki', 'short'],
  ['domyslny', 'default'], ['domyslna', 'default'], ['domyslne', 'default'],
  ['strona', 'page'], ['strony', 'page'], ['stron', 'page'],
  ['lista', 'list'], ['listy', 'list'], ['list', 'list'],
  ['zmiana', 'change'], ['zmiany', 'change'], ['zmienic', 'change'],
  ['sprawdzic', 'check'], ['sprawdzenie', 'check'], ['sprawdz', 'check'],
  ['przed', 'before'], ['po', 'after'], ['nowy', 'new'], ['nowe', 'new'],
  ['stary', 'old'], ['stare', 'old'], ['wersjonowanie', 'versioning'],
  ['bezpieczenstwo', 'security'], ['bezpieczenstwa', 'security'],
  ['polityka', 'policy'], ['polityki', 'policy'], ['polityke', 'policy'],
  ['budzet', 'budget'], ['budzetu', 'budget'], ['pamieci', 'memory'],
  ['kopia', 'backup'], ['kopie', 'backup'], ['kopii', 'backup'],
  ['przywrocic', 'restore'], ['przywracanie', 'restore'],
  ['zadanie_testowe', 'test'], ['wynik', 'result'], ['wyniki', 'result'], ['wynikow', 'result'],
  ['szybkosc', 'speed'], ['czas', 'time'], ['czasu', 'time'],
  ['rozmiar_pliku', 'size'], ['kod', 'code'], ['kodzie', 'code'],
  ['wdrozenie', 'deploy'], ['wdrozyc', 'deploy'], ['wydanie', 'release'],
  ['wydania', 'release'], ['wydanie_wersji', 'release'],
  // R408: common English plurals and domain forms (folded, ASCII only).
  ['wstrzykiwan', 'injection'], ['wstrzykiwanie', 'injection'], ['wstrzykiwaniem', 'injection'],
  ['zmian', 'change'], ['zmiana', 'change'], ['zmianie', 'change'],
  ['punkty', 'endpoint'], ['punktow', 'endpoint'], ['punkt', 'endpoint'],
  ['koncowy', 'endpoint'], ['koncowe', 'endpoint'], ['koncowych', 'endpoint'],
  ['consents', 'consent'], ['zgody', 'consent'],
  ['steps', 'step'], ['kroki', 'step'], ['krokow', 'step'],
  ['self', 'self'], ['setup', 'setup'], ['konfiguracja', 'setup'], ['samoobsluga', 'self-setup'],
  ['klient', 'client'], ['klienta', 'client'], ['klienci', 'client'],
  ['czytac', 'read'], ['odczytac', 'read'], ['czyta', 'read'], ['czytelny', 'readable'],
  ['czytelna', 'readable'], ['maszynowy', 'machine-readable'], ['maszynowa', 'machine-readable'],
  ['gaps', 'gap'], ['priorytety', 'priority'], ['priorytetow', 'priority'],
  ['grudnia', 'december'], ['grudzien', 'december'], ['december', 'december'],
  ['rozwoj', 'development'], ['rozwoju', 'development'], ['rozwojowy', 'development'],
  ['workflow', 'workflow'], ['workflows', 'workflow'], ['przeplyw', 'workflow'], ['przeplywy', 'workflow'],
  ['guides', 'guide'], ['przewodniki', 'guide'], ['przewodnika', 'guide'],
  ['wyswietlic', 'view'], ['wyswietlanie', 'view'], ['podglad', 'view'], ['widok', 'view'],
  ['logs', 'log'], ['logi', 'log'], ['logow', 'log'],
  ['reboot', 'reboot'], ['ponowne', 'reboot'], ['uruchomienie', 'reboot'],
  ['updates', 'update'], ['aktualizacje', 'update'], ['aktualizacji', 'update'],
  ['archive', 'archive'], ['archiwum', 'archive'], ['archiwizacji', 'archive'],
  ['incoming', 'incoming'], ['przychodzace', 'incoming'], ['przychodzacych', 'incoming'],
  ['bodies', 'body'], ['ciala', 'body'], ['cial', 'body'],
  ['packing', 'packing'], ['pakowanie', 'packing'], ['pakowania', 'packing'],
  ['choose', 'choose'], ['wybiera', 'choose'], ['wybrac', 'choose'], ['wybierac', 'choose'],
  ['rate', 'rate'], ['ocenia', 'rate'], ['oceniac', 'rate'], ['ocenic', 'rate'],
  ['fragments', 'fragment'], ['fragmenty', 'fragment'], ['fragmentow', 'fragment'],
  ['hidden', 'hidden'], ['ukryte', 'hidden'], ['ukryty', 'hidden'], ['ukrytych', 'hidden'],
  ['screening', 'screen'], ['skanowanie', 'screen'], ['skanuje', 'screen'], ['skaner', 'scanner'],
  ['third-party', 'third-party'], ['zewnetrzne', 'third-party'], ['zewnetrznych', 'third-party'],
  ['page', 'page'], ['strona', 'page'], ['strony', 'page'], ['rozmiar', 'size'], ['size', 'size'],
  ['default', 'default'], ['domyslny', 'default'], ['domyslna', 'default'], ['domyslne', 'default'],
  ['defined', 'defined'], ['zdefiniowany', 'defined'], ['zdefiniowana', 'defined'], ['zdefiniowane', 'defined'],
  ['list', 'list'], ['lista', 'list'], ['listy', 'list'], ['reply', 'reply'], ['odpowiedz', 'reply'],
  ['finder', 'finder'], ['wyszukiwarka', 'finder'], ['wyszukiwania', 'search'], ['execute', 'execute'],
  ['notes', 'note'], ['notatki', 'note'], ['notatek', 'note'], ['zapisane', 'saved'], ['zapisanych', 'saved'],
  ['tresc', 'content'], ['tresci', 'content'], ['content', 'content'], ['untrusted', 'untrusted'],
  ['niezaufanej', 'untrusted'], ['niezaufanych', 'untrusted'], ['niezaufana', 'untrusted'],
  ['instruction', 'instruction'], ['instructions', 'instruction'], ['instrukcja', 'instruction'], ['instrukcji', 'instruction'],
  ['injections', 'injection'], ['detect', 'detect'], ['detekcja', 'detect'], ['wykrywanie', 'detect'],
  ['fragments', 'fragment'], ['kontekst', 'context'], ['kontekstu', 'context'], ['context', 'context'],
  ['agent', 'agent'], ['agenta', 'agent'], ['agentowi', 'agent'], ['machine', 'machine'], ['maszyna', 'machine'],
  ['card', 'card'], ['karta', 'card'], ['karty', 'card'], ['catalog', 'catalog'], ['katalog', 'catalog'], ['katalogu', 'catalog'],
  ['incident', 'incident'], ['incydentu', 'incident'], ['incydenty', 'incident'], ['supply', 'supply'], ['dostaw', 'supply'], ['dostawy', 'supply'],
  ['response', 'response'], ['reakcji', 'response'], ['reakcja', 'response'], ['playbook', 'playbook'], ['playbooks', 'playbook'],
  ['repair', 'repair'], ['naprawic', 'repair'], ['naprawa', 'repair'], ['naprawy', 'repair'],
  ['test', 'test'], ['tests', 'test'], ['testy', 'test'], ['testow', 'test'],
  ['console', 'console'], ['konsola', 'console'], ['konsoli', 'console'], ['restart', 'restart'], ['restartu', 'restart'],
  ['automatic', 'automatic'], ['automatyczne', 'automatic'], ['automatycznych', 'automatic'], ['interval', 'interval'], ['interwal', 'interval'],
  ['disable', 'disable'], ['wylaczyc', 'disable'], ['wylaczenie', 'disable'], ['approve', 'approve'], ['zatwierdzic', 'approve'], ['reject', 'reject'], ['odrzucic', 'reject'],
  // R408: English plural forms mapped to Polish stems (first item is Polish).
  ['aktualizacje', 'updates'], ['zgody', 'consents'], ['kroki', 'steps'], ['luki', 'gaps'],
  ['priorytety', 'priorities'], ['przewodniki', 'guides'], ['logi', 'logs'], ['ciala', 'bodies'],
  ['fragmenty', 'fragments'], ['notatki', 'notes'], ['instrukcje', 'instructions'],
  ['testy', 'tests'], ['pliki', 'files'], ['strony', 'pages'], ['listy', 'lists'],
  ['wyniki', 'results'], ['zmiany', 'changes'], ['plany', 'plans'], ['raporty', 'reports'],
  ['karty', 'cards'], ['narzedzia', 'tools'], ['notatki', 'notes'], ['odpowiedzi', 'replies'],
  ['polecenia', 'commands'], ['zadania', 'requests'], ['operacje', 'operations'],
  ['sciezki', 'paths'], ['foldery', 'folders'], ['ustawienia', 'settings'],
]
// i18n-data-end

const PL_TO_EN = new Map<string, string[]>()
const EN_TO_PL = new Map<string, string[]>()
for (const [pl, en] of PL_EN_GLOSSARY) {
  const plKey = foldTerm(pl)
  const enKey = foldTerm(en)
  if (!PL_TO_EN.has(plKey)) PL_TO_EN.set(plKey, [])
  if (!PL_TO_EN.get(plKey)!.includes(enKey)) PL_TO_EN.get(plKey)!.push(enKey)
  if (!EN_TO_PL.has(enKey)) EN_TO_PL.set(enKey, [])
  if (!EN_TO_PL.get(enKey)!.includes(plKey)) EN_TO_PL.get(enKey)!.push(plKey)
}

/** R408: query-side bilingual expansions for one raw token. */
export function ragBilingualExpansions(raw: string): string[] {
  const folded = foldTerm(raw)
  return [...new Set([...(PL_TO_EN.get(folded) ?? []), ...(EN_TO_PL.get(folded) ?? [])])]
}

function localTokens(text: string): string[] {
  const out: string[] = []
  const lowered = text.normalize('NFKC').toLowerCase()
  for (const match of lowered.matchAll(/[\p{L}\p{N}]+/gu)) {
    const token = match[0]
    if (token.length < 2) continue
    if (RAG_QUERY_STOPWORDS.has(token)) continue
    out.push(token)
  }
  return out
}

function addTokenFeatures(vector: Float32Array, token: string, weight: number, bigrams: boolean): void {
  addProjection(vector, 0, token, weight * RAG_LOCAL_EMBED_WORD_WEIGHT)
  const padded = `^${token}$`
  const n = RAG_LOCAL_EMBED_CHAR_NGRAM
  if (padded.length >= n) {
    for (let i = 0; i <= padded.length - n; i += 1) {
      addProjection(
        vector,
        0x9e3779b9,
        padded.slice(i, i + n),
        weight * RAG_LOCAL_EMBED_CHAR_WEIGHT,
      )
    }
  }
  void bigrams
}

function addBigrams(vector: Float32Array, tokens: string[], weight: number): void {
  for (let i = 0; i + 1 < tokens.length; i += 1) {
    addProjection(vector, 0x85ebca6b, `${tokens[i]}_${tokens[i + 1]}`, weight)
  }
}

function normalizeVector(vector: Float32Array): number[] {
  let norm = 0
  for (let i = 0; i < vector.length; i += 1) norm += vector[i]! * vector[i]!
  norm = Math.sqrt(norm)
  if (norm > 0) {
    for (let i = 0; i < vector.length; i += 1) vector[i] = vector[i]! / norm
  }
  return Array.from(vector)
}

/** Deterministic local embedding: hashed character n-grams plus word hashes. */
export class LocalRagEmbedder implements RagEmbedder {
  readonly model: string
  readonly dimension: number
  readonly algorithm: string
  readonly version = RAG_EMBED_VERSION
  readonly quantization: RagVectorQuantization
  readonly profile: LocalRagProfile

  constructor(options: LocalRagEmbedderOptions = {}) {
    this.profile = options.profile ?? 'combined'
    this.quantization = options.quantization ?? 'int8'
    const requested = options.dimension ?? (this.profile === 'combined' ? RAG_LOCAL_EMBED_DIM_V2 : RAG_LOCAL_EMBED_DIM)
    this.dimension = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : RAG_LOCAL_EMBED_DIM
    const suffix = this.dimension === RAG_LOCAL_EMBED_DIM ? '' : `-d${this.dimension}`
    if (this.profile === 'v1') {
      this.model = `${RAG_LOCAL_EMBED_MODEL}${suffix}`
      this.algorithm = RAG_LOCAL_EMBED_ALGORITHM
    } else if (this.profile === 'bigram') {
      this.model = `mcp-aio/local-hash-bigram-v1${suffix}`
      this.algorithm = 'hashed-char3-word-bigram-v1'
    } else if (this.profile === 'glossary') {
      this.model = `mcp-aio/local-hash-glossary-v1${suffix}`
      this.algorithm = 'hashed-char3-word-glossary-v1'
    } else {
      this.model = `${RAG_LOCAL_EMBED_MODEL_V2}${suffix}`
      this.algorithm = RAG_LOCAL_EMBED_ALGORITHM_V2
    }
  }

  private usesBigrams(): boolean {
    return this.profile === 'bigram' || this.profile === 'combined'
  }

  private usesGlossary(): boolean {
    return this.profile === 'glossary' || this.profile === 'combined'
  }

  embedSync(texts: string[]): number[][] {
    return texts.map((text) => {
      const vector = new Float32Array(this.dimension)
      const tokens = localTokens(text)
      for (const token of tokens) addTokenFeatures(vector, token, 1, this.usesBigrams())
      if (this.usesBigrams()) addBigrams(vector, tokens, RAG_LOCAL_EMBED_BIGRAM_WEIGHT)
      return normalizeVector(vector)
    })
  }

  /** Query-side embedding: same features plus bilingual/synonym expansion. */
  embedQuerySync(query: string): number[] {
    if (!this.usesGlossary()) return this.embedSync([query])[0]!
    const vector = new Float32Array(this.dimension)
    const tokens = localTokens(query)
    for (const token of tokens) addTokenFeatures(vector, token, 1, this.usesBigrams())
    if (this.usesBigrams()) addBigrams(vector, tokens, RAG_LOCAL_EMBED_BIGRAM_WEIGHT)
    for (const token of tokens) {
      for (const expansion of ragBilingualExpansions(token)) {
        addTokenFeatures(vector, expansion, RAG_LOCAL_EMBED_EXPANSION_WEIGHT, this.usesBigrams())
      }
      for (const variant of ragQueryTermVariants(token)) {
        if (variant === token) continue
        if (ragBilingualExpansions(token).includes(variant)) continue
        addTokenFeatures(vector, variant, RAG_LOCAL_EMBED_VARIANT_WEIGHT, this.usesBigrams())
      }
    }
    return normalizeVector(vector)
  }

  async embed(texts: string[]): Promise<number[][]> {
    return this.embedSync(texts)
  }
}

export interface RemoteRagEmbedderOptions {
  providerId?: string | null
  model?: string | null
  dimension?: number | null
  timeoutMs?: number
}

/** Optional remote embedder backed by the owner's configured AI provider. */
export class RemoteRagEmbedder implements RagEmbedder {
  readonly algorithm: string
  readonly version = RAG_EMBED_VERSION
  readonly quantization: RagVectorQuantization = 'float'
  private resolvedDimension: number
  private readonly timeoutMs: number

  constructor(
    private readonly provider: {
      id: string
      apiFormat: string
      baseUrl: string
      extraHeaders: Record<string, string>
    },
    private readonly apiKey: string,
    readonly model: string,
    dimension: number,
    timeoutMs: number,
  ) {
    this.algorithm = `remote-${provider.apiFormat}`
    this.resolvedDimension = dimension
    this.timeoutMs = timeoutMs
  }

  get dimension(): number {
    return this.resolvedDimension
  }

  private async request(texts: string[]): Promise<number[][]> {
    const baseUrl = this.provider.baseUrl.replace(/\/+$/, '')
    const headers: Record<string, string> = {
      ...this.provider.extraHeaders,
      'content-type': 'application/json',
    }
    const signal = AbortSignal.timeout(Math.min(Math.max(this.timeoutMs, 1000), 60_000))
    if (this.provider.apiFormat === 'openai-compatible') {
      const response = await fetch(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers: { ...headers, authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ model: this.model, input: texts }),
        signal,
      })
      if (!response.ok) throw new Error(`remote embedding failed with HTTP ${response.status}`)
      const json = (await response.json()) as { data?: Array<{ embedding?: number[] }> }
      const data = json.data
      if (!Array.isArray(data) || data.length !== texts.length) {
        throw new Error('remote embedding response has the wrong shape')
      }
      const vectors = data.map((item) => item.embedding)
      if (vectors.some((vector) => !Array.isArray(vector) || vector.length === 0)) {
        throw new Error('remote embedding response has an empty vector')
      }
      return vectors as number[][]
    }
    if (this.provider.apiFormat === 'gemini') {
      const url = `${baseUrl}/v1beta/models/${encodeURIComponent(this.model)}:batchEmbedContents?key=${encodeURIComponent(this.apiKey)}`
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model: `models/${this.model}`,
            content: { parts: [{ text }] },
          })),
        }),
        signal,
      })
      if (!response.ok) throw new Error(`remote embedding failed with HTTP ${response.status}`)
      const json = (await response.json()) as { embeddings?: Array<{ values?: number[] }> }
      const embeddings = json.embeddings
      if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
        throw new Error('remote embedding response has the wrong shape')
      }
      const vectors = embeddings.map((item) => item.values)
      if (vectors.some((vector) => !Array.isArray(vector) || vector.length === 0)) {
        throw new Error('remote embedding response has an empty vector')
      }
      return vectors as number[][]
    }
    throw new Error(`provider format "${this.provider.apiFormat}" does not support embeddings`)
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return []
    const vectors = await this.request(texts)
    const first = vectors[0]!
    if (vectors.some((vector) => vector.length !== first.length)) {
      throw new Error('remote embedding response has mixed dimensions')
    }
    if (this.resolvedDimension === 0) this.resolvedDimension = first.length
    if (first.length !== this.resolvedDimension) {
      throw new Error(
        `remote embedding dimension changed: expected ${this.resolvedDimension}, got ${first.length}`,
      )
    }
    return vectors
  }
}

export function resolveRagEmbeddingMode(env: NodeJS.ProcessEnv = process.env): RagEmbeddingMode {
  const raw = env.AGENT_ENV_RAG_EMBEDDINGS?.trim().toLowerCase()
  if (raw === 'off' || raw === '0' || raw === 'false' || raw === 'none') return 'off'
  if (raw === 'remote') return 'remote'
  return 'local'
}

export interface ResolveRagEmbedderOptions extends RemoteRagEmbedderOptions {
  env?: NodeJS.ProcessEnv
}

/**
 * Resolve the configured embedder. Returns null when embeddings are off or
 * when remote mode has no configured provider/key; search then stays
 * lexical-only and byte-identical to the pre-vector ranking.
 */
export async function resolveRagEmbedder(
  config: Config,
  options: ResolveRagEmbedderOptions = {},
): Promise<RagEmbedder | null> {
  const env = options.env ?? process.env
  const mode = resolveRagEmbeddingMode(env)
  if (mode === 'off') return null
  if (mode === 'local') return new LocalRagEmbedder()

  try {
    const secrets = new SecretStore(config.secretsFile, config.secretKey)
    const providers = new InferenceProviderStore(config, secrets)
    const providerId = options.providerId ?? env.AGENT_ENV_RAG_EMBED_PROVIDER?.trim() ?? null
    const active = await providers.resolveActiveProvider(providerId || null)
    if (active.provider.apiFormat === 'anthropic') return null
    const model = (options.model ?? env.AGENT_ENV_RAG_EMBED_MODEL?.trim()) || active.provider.defaultModel
    if (!model) return null
    const dimRaw = options.dimension ?? Number.parseInt(env.AGENT_ENV_RAG_EMBED_DIM?.trim() ?? '', 10)
    const dimension = Number.isFinite(dimRaw) && dimRaw > 0 ? dimRaw : 0
    const timeoutMs = Number.isFinite(options.timeoutMs) && (options.timeoutMs ?? 0) > 0
      ? options.timeoutMs!
      : config.inferenceTimeoutMs
    return new RemoteRagEmbedder(
      {
        id: active.provider.id,
        apiFormat: active.provider.apiFormat,
        baseUrl: active.provider.baseUrl,
        extraHeaders: active.provider.extraHeaders,
      },
      active.apiKey,
      `${active.provider.apiFormat}/${model}`,
      dimension,
      timeoutMs,
    )
  } catch {
    // Remote mode is optional: a missing provider or key falls back to lexical.
    return null
  }
}
