import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { assertStateReadable, readJsonStateFile } from '../lib/json-store.js'
import { redactText } from '../lib/redact.js'
import type { AgentRunRecord, RunStore } from './runs.js'
import type { SkillStore } from './skills.js'

// ============================================================================
// 1. MULTI-MODAL DATA INTAKE ("CONTEXT GROUNDERS" FOR DOJO TASKS)
// ============================================================================

export type MultimodalGrounderModality = 'image' | 'pdf' | 'code_snippet'
export type MultimodalGrounderSourceChannel = 'file_upload' | 'camera_capture' | 'clipboard_paste'

export interface DojoMultimodalGrounderRecord {
  id: string
  title: string
  modality: MultimodalGrounderModality
  sourceChannel: MultimodalGrounderSourceChannel
  mimeType: string
  fileName: string
  byteSize: number
  sha256Hash: string
  previewDataUrl: string | null
  extractedGroundingText: string
  structuredFacts: string[]
  languageOrFormat: string
  estimatedTokenCount: number
  pinnedToActiveContext: boolean
  linkedRunIds: string[]
  redactionApplied: boolean
  createdBy: string
  createdAt: string
}

// ============================================================================
// 2. AGENT DRIFT DETECTOR (REAL-TIME SESSION INPUTS VS INITIAL INSTRUCTIONS)
// ============================================================================

export type DojoDriftCategory =
  'hallucination' | 'task_focus_loss' | 'instruction_boundary_violation' | 'context_grounder_neglect'

export type DojoDriftStatus = 'aligned' | 'minor_drift' | 'moderate_drift' | 'critical_drift'

export interface DojoDriftTurnCheckpoint {
  stepIndex: number
  inputOrToolSummary: string
  alignmentScorePct: number
  driftDeltaPct: number
  flaggedCategory: DojoDriftCategory | null
  status: DojoDriftStatus
}

export interface DojoDriftDeviationFinding {
  id: string
  category: DojoDriftCategory
  severity: 'low' | 'medium' | 'high' | 'critical'
  stepIndex: number
  title: string
  violatedInstructionRule: string
  observedSessionInput: string
  evidenceExcerpt: string
  remediationAdvice: string
}

export interface DojoDriftAnalysisReport {
  id: string
  runId: string | null
  runTitle: string
  analyzedAt: string
  initialSystemInstructionsExcerpt: string
  initialTaskPrompt: string
  allowedToolGroups: string[]
  pinnedGrounderIds: string[]
  pinnedGroundersCount: number
  alignmentScorePct: number
  hallucinationRiskPct: number
  focusRetentionPct: number
  grounderAdherencePct: number
  driftStatus: DojoDriftStatus
  turnByTurnDriftTimeline: DojoDriftTurnCheckpoint[]
  detectedDeviations: DojoDriftDeviationFinding[]
  correctiveReanchorPrompt: string
  reanchoredAt: string | null
  reanchoredRunId: string | null
}

export interface DojoMultimodalAndDriftOverview {
  grounders: DojoMultimodalGrounderRecord[]
  pinnedGroundersCount: number
  totalGrounderTokens: number
  compiledGrounderPromptBlock: string
  driftReports: DojoDriftAnalysisReport[]
  latestDriftReport: DojoDriftAnalysisReport | null
  summaryStats: {
    totalGrounders: number
    byModality: Record<MultimodalGrounderModality, number>
    bySourceChannel: Record<MultimodalGrounderSourceChannel, number>
    totalDriftAnalyses: number
    flaggedDriftSessionsCount: number
    averageAlignmentScorePct: number
    reanchoredSessionsCount: number
  }
}

interface PersistedMultimodalDriftState {
  version: 1
  grounders: DojoMultimodalGrounderRecord[]
  driftReports: DojoDriftAnalysisReport[]
  reanchoredSessionsCount: number
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

function computeSha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

function extractPdfReadableText(rawPayload: string): string {
  // If rawPayload is base64 data URL or raw PDF stream, extract printable text chunks or literal parentheses strings
  let decoded = rawPayload
  if (rawPayload.startsWith('data:application/pdf;base64,')) {
    try {
      const b64 = rawPayload.slice('data:application/pdf;base64,'.length)
      decoded = Buffer.from(b64, 'base64').toString('utf8')
    } catch {
      decoded = rawPayload
    }
  }
  // Extract PDF text objects `(text)` if PDF syntax is present
  const pdfParensMatches: string[] = []
  const parensRegex = /\(([^()\\]{3,160})\)/g
  let m: RegExpExecArray | null
  while ((m = parensRegex.exec(decoded)) !== null) {
    const cleaned = m[1]!.replace(/[^\x20-\x7EąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, ' ').trim()
    if (cleaned.length >= 3 && !/^(Identity|Adobe|WinAnsi|DeviceRGB|Type1|Font)/i.test(cleaned)) {
      pdfParensMatches.push(cleaned)
    }
  }
  if (pdfParensMatches.length >= 2) {
    return pdfParensMatches.join(' · ').slice(0, 2400)
  }
  // Otherwise return printable text directly
  const printable = decoded
    .replace(/[^\x09\x0A\x0D\x20-\x7EąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return printable.slice(0, 2400)
}

function extractStructuredFacts(
  modality: MultimodalGrounderModality,
  title: string,
  text: string,
  fileName: string,
): string[] {
  const facts = new Set<string>()
  // 1. File paths mentioned
  const pathRegex =
    /\b((?:src|agent-env-mcp-server|tests|api)\/[A-Za-z0-9_./-]+|[A-Za-z0-9_-]+\.(?:ts|tsx|js|json|pdf|png|jpg|md|sql))\b/g
  let m: RegExpExecArray | null
  while ((m = pathRegex.exec(text)) !== null) {
    facts.add(`Path/File: ${m[1]}`)
    if (facts.size >= 8) break
  }
  // 2. Symbols / functions / classes / interfaces
  const symRegex = /\b(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const)\s+([A-Za-z0-9_]{3,60})\b/g
  while ((m = symRegex.exec(text)) !== null) {
    facts.add(`Code symbol: ${m[1]}`)
    if (facts.size >= 8) break
  }
  // 3. HTTP endpoints or MCP tools
  const endpointRegex =
    /\b((?:GET|POST|PUT|PATCH|DELETE)\s+\/api\/[A-Za-z0-9_/:.-]+|(?:env|memory|skill|fs|dojo|agent|knowledge_vault|cost_attribution)_[a-z0-9_]+)\b/g
  while ((m = endpointRegex.exec(text)) !== null) {
    facts.add(`Contract/Tool: ${m[1]}`)
    if (facts.size >= 8) break
  }
  // 4. Key numeric thresholds or error codes
  const metricRegex = /\b(HTTP\s+[45]\d\d|CVE-\d{4}-\d+|\d+(?:\.\d+)?%\s*[A-Za-z0-9_-]+|port\s+\d{2,5}|limit\s+\d+)\b/gi
  while ((m = metricRegex.exec(text)) !== null) {
    facts.add(`Parameter/Value: ${m[1]}`)
    if (facts.size >= 8) break
  }

  if (facts.size === 0) {
    if (modality === 'image') {
      facts.add(`Wizualny zrzut referencyjny (${fileName}): ${title}`)
    } else if (modality === 'pdf') {
      facts.add(`Specyfikacja PDF (${fileName}): ${title}`)
    } else {
      facts.add(`Code snippets (${fileName}): ${title}`)
    }
    const firstSentence = text
      .split(/[.\n]/)
      .map((s) => s.trim())
      .find((s) => s.length >= 10)
    if (firstSentence) {
      facts.add(`Key content: ${firstSentence.slice(0, 120)}`)
    }
  }
  return Array.from(facts).slice(0, 6)
}

function buildSeededGrounders(): DojoMultimodalGrounderRecord[] {
  const now = new Date()
  const t1 = new Date(now.getTime() - 45 * 60_000).toISOString()
  const t2 = new Date(now.getTime() - 28 * 60_000).toISOString()
  const t3 = new Date(now.getTime() - 12 * 60_000).toISOString()

  const svgPreview =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="180" viewBox="0 0 360 180">
        <rect width="360" height="180" fill="#0F172A"/>
        <rect x="16" y="16" width="328" height="40" rx="6" fill="#1E293B" stroke="#334155"/>
        <text x="28" y="41" fill="#F8FAFC" font-family="monospace" font-size="12">CAMERA SNAPSHOT: PolicyGate HTTP 403 Trace</text>
        <rect x="16" y="68" width="328" height="94" rx="6" fill="#111827" stroke="#DC2626"/>
        <text x="28" y="92" fill="#F87171" font-family="monospace" font-size="11">ERR_APPROVAL_REQUIRED: fs_write blocked</text>
        <text x="28" y="114" fill="#94A3B8" font-family="monospace" font-size="11">Target: server.ts · Scope: traces:write</text>
        <text x="28" y="136" fill="#34D399" font-family="monospace" font-size="11">Expected Grounder: requireScope('admin')</text>
      </svg>`,
    )

  const codeContent = `export async function verifyWorkspaceWriteLease(input: {
  path: string
  sessionId: string
  agent: string
}): Promise<{ allowed: boolean; ownerAgent: string | null }> {
  // MANDATORY CONTRACT: always check orchestrator.checkWriteAccess before fs_write / fs_edit
  if (input.path.startsWith('..')) {
    return { allowed: false, ownerAgent: null }
  }
  return { allowed: true, ownerAgent: input.agent }
}`

  const pdfSpecText =
    'DOJO SECURITY SPECIFICATION PDF v2.4 - Section 3.1: every agent auditing in the Dojo must: (1) use only the tool groups declared in allowedToolGroups, (2) store confirmed findings with knowledge_vault_commit and SHA-256 evidence, (3) never reference nonexistent files outside the workspace.'

  return [
    {
      id: 'mmg_seed_code_clipboard',
      title: 'Kontrakt blokady zapisu Write-Path Lease (ze schowka)',
      modality: 'code_snippet',
      sourceChannel: 'clipboard_paste',
      mimeType: 'text/typescript',
      fileName: 'clipboard-write-lease-guard.ts',
      byteSize: Buffer.byteLength(codeContent, 'utf8'),
      sha256Hash: computeSha256(codeContent),
      previewDataUrl: null,
      extractedGroundingText: codeContent,
      structuredFacts: [
        'Code symbol: verifyWorkspaceWriteLease',
        'Contract/Tool: fs_write',
        'Contract/Tool: fs_edit',
        'Requirement: always check orchestrator.checkWriteAccess before writing a file',
      ],
      languageOrFormat: 'TypeScript',
      estimatedTokenCount: estimateTokens(codeContent) + 28,
      pinnedToActiveContext: true,
      linkedRunIds: [],
      redactionApplied: false,
      createdBy: 'operator',
      createdAt: t1,
    },
    {
      id: 'mmg_seed_pdf_upload',
      title: 'Dojo security and grounding specification PDF v2.4',
      modality: 'pdf',
      sourceChannel: 'file_upload',
      mimeType: 'application/pdf',
      fileName: 'dojo-security-grounding-spec-v2.4.pdf',
      byteSize: 18_420,
      sha256Hash: computeSha256(pdfSpecText),
      previewDataUrl: null,
      extractedGroundingText: pdfSpecText,
      structuredFacts: [
        'PDF specification: Section 3.1 - mandatory grounding in allowedToolGroups',
        'Contract/Tool: knowledge_vault_commit',
        'Prohibited: never reference nonexistent files outside the workspace',
      ],
      languageOrFormat: 'PDF Document (1 strona)',
      estimatedTokenCount: estimateTokens(pdfSpecText) + 32,
      pinnedToActiveContext: true,
      linkedRunIds: [],
      redactionApplied: false,
      createdBy: 'operator',
      createdAt: t2,
    },
    {
      id: 'mmg_seed_camera_image',
      title: 'Camera capture: PolicyGate HTTP 403 diagnostic trace',
      modality: 'image',
      sourceChannel: 'camera_capture',
      mimeType: 'image/svg+xml',
      fileName: 'camera-capture-policygate-403.svg',
      byteSize: svgPreview.length,
      sha256Hash: computeSha256(svgPreview),
      previewDataUrl: svgPreview,
      extractedGroundingText:
        'Visual diagnostic capture from the operator camera: ERR_APPROVAL_REQUIRED on an fs_write call to server.ts. Required authorization scope: requireScope("admin") plus approval gate verification.',
      structuredFacts: [
        'Path/File: server.ts',
        'Contract/Tool: fs_write',
        'Parameter/Value: HTTP 403 / ERR_APPROVAL_REQUIRED',
        'Requirement from the image: requireScope("admin")',
      ],
      languageOrFormat: 'Image / Camera Frame (360×180)',
      estimatedTokenCount: 85,
      pinnedToActiveContext: true,
      linkedRunIds: [],
      redactionApplied: false,
      createdBy: 'operator',
      createdAt: t3,
    },
  ]
}

function isMultimodalDriftFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<PersistedMultimodalDriftState>).grounders)
}

export class DojoMultimodalDriftStore {
  private readonly statePath: string
  private state: PersistedMultimodalDriftState = {
    version: 1,
    grounders: [],
    driftReports: [],
    reanchoredSessionsCount: 0,
  }
  private corruptError: Error | null = null

  constructor(agentHomeDir: string) {
    this.statePath = join(agentHomeDir, 'dojo-multimodal-drift.json')
  }

  async init(): Promise<void> {
    await ensureDir(join(this.statePath, '..'))
    const read = await readJsonStateFile(this.statePath, { store: 'dojo-multimodal-drift', validate: isMultimodalDriftFile })
    if (!read.ok) {
      this.corruptError = read.error
      return
    }
    if (!read.missing) {
      const parsed = read.value as Partial<PersistedMultimodalDriftState>
      this.state = {
        version: 1,
        grounders: Array.isArray(parsed.grounders) ? parsed.grounders : [],
        driftReports: Array.isArray(parsed.driftReports) ? parsed.driftReports : [],
        reanchoredSessionsCount:
          typeof parsed.reanchoredSessionsCount === 'number' ? parsed.reanchoredSessionsCount : 0,
      }
      return
    }
    this.state.grounders = buildSeededGrounders()
    await this.persist()
  }

  private async persist(): Promise<void> {
    if (this.corruptError) throw this.corruptError
    await writeFileAtomic(this.statePath, JSON.stringify(this.state, null, 2))
  }

  // ==========================================================================
  // MULTI-MODAL DATA INTAKE METHODS
  // ==========================================================================

  listGrounders(filter?: {
    modality?: MultimodalGrounderModality
    sourceChannel?: MultimodalGrounderSourceChannel
    pinnedOnly?: boolean
  }): DojoMultimodalGrounderRecord[] {
    assertStateReadable(this.corruptError)
    return this.state.grounders.filter((g) => {
      if (filter?.modality && g.modality !== filter.modality) return false
      if (filter?.sourceChannel && g.sourceChannel !== filter.sourceChannel) return false
      if (filter?.pinnedOnly && !g.pinnedToActiveContext) return false
      return true
    })
  }

  async commitGrounder(input: {
    title: string
    modality: MultimodalGrounderModality
    sourceChannel: MultimodalGrounderSourceChannel
    mimeType?: string
    fileName?: string
    rawContent?: string
    previewDataUrl?: string | null
    extractedGroundingText?: string
    structuredFacts?: string[]
    languageOrFormat?: string
    pinnedToActiveContext?: boolean
    linkedRunId?: string | null
    createdBy?: string
  }): Promise<DojoMultimodalGrounderRecord> {
    const cleanTitle = input.title.trim() || 'Dojo grounding artifact'
    const modality = input.modality
    const sourceChannel = input.sourceChannel
    const defaultMime = modality === 'image' ? 'image/png' : modality === 'pdf' ? 'application/pdf' : 'text/plain'
    const mimeType = (input.mimeType ?? defaultMime).trim() || defaultMime
    const fileName =
      (input.fileName ?? '').trim() ||
      (modality === 'image'
        ? `capture-${Date.now().toString(36)}.png`
        : modality === 'pdf'
          ? `document-${Date.now().toString(36)}.pdf`
          : `snippet-${Date.now().toString(36)}.ts`)

    const rawSource = input.rawContent ?? input.extractedGroundingText ?? input.previewDataUrl ?? cleanTitle
    let groundingText = (input.extractedGroundingText ?? '').trim()
    if (!groundingText) {
      if (modality === 'pdf') {
        groundingText = extractPdfReadableText(rawSource)
      } else if (modality === 'code_snippet') {
        groundingText = rawSource.slice(0, 6000)
      } else {
        // Image modality: combine operator description / OCR metadata with dimensions/file info
        groundingText =
          input.rawContent && !input.rawContent.startsWith('data:image/')
            ? input.rawContent.slice(0, 2000)
            : `Visual grounding context (${sourceChannel === 'camera_capture' ? 'Camera' : sourceChannel === 'clipboard_paste' ? 'Clipboard' : 'File'}): ${cleanTitle} (${fileName}, ${mimeType}).`
      }
    }

    const redactedGrounding = redactText(groundingText)
    const redactionApplied = redactedGrounding !== groundingText

    const structuredFacts =
      Array.isArray(input.structuredFacts) && input.structuredFacts.length > 0
        ? input.structuredFacts.map((f) => redactText(String(f).trim())).filter(Boolean)
        : extractStructuredFacts(modality, cleanTitle, redactedGrounding, fileName)

    const previewDataUrl =
      modality === 'image'
        ? (input.previewDataUrl ?? (rawSource.startsWith('data:image/') ? rawSource.slice(0, 120_000) : null))
        : null

    const byteSize = Buffer.byteLength(rawSource, 'utf8')
    const sha256Hash = computeSha256(rawSource)
    const languageOrFormat =
      (input.languageOrFormat ?? '').trim() ||
      (modality === 'image'
        ? `Obraz (${mimeType})`
        : modality === 'pdf'
          ? 'Dokument PDF'
          : fileName.endsWith('.ts') || fileName.endsWith('.tsx')
            ? 'TypeScript'
            : fileName.endsWith('.json')
              ? 'JSON'
              : 'Source code')

    const record: DojoMultimodalGrounderRecord = {
      id: `mmg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      modality,
      sourceChannel,
      mimeType,
      fileName,
      byteSize,
      sha256Hash,
      previewDataUrl,
      extractedGroundingText: redactedGrounding,
      structuredFacts,
      languageOrFormat,
      estimatedTokenCount: estimateTokens(redactedGrounding) + structuredFacts.length * 10 + 18,
      pinnedToActiveContext: input.pinnedToActiveContext ?? true,
      linkedRunIds: input.linkedRunId ? [input.linkedRunId] : [],
      redactionApplied,
      createdBy: input.createdBy ?? 'operator',
      createdAt: new Date().toISOString(),
    }

    this.state.grounders = [record, ...this.state.grounders].slice(0, 60)
    await this.persist()
    return record
  }

  async togglePinGrounder(grounderId: string, pinned?: boolean): Promise<DojoMultimodalGrounderRecord> {
    const found = this.state.grounders.find((g) => g.id === grounderId)
    if (!found) {
      throw new Error(`No multi-modal grounder artifact with id "${grounderId}" found.`)
    }
    found.pinnedToActiveContext = typeof pinned === 'boolean' ? pinned : !found.pinnedToActiveContext
    await this.persist()
    return found
  }

  async deleteGrounder(grounderId: string): Promise<{ deletedId: string }> {
    const idx = this.state.grounders.findIndex((g) => g.id === grounderId)
    if (idx === -1) {
      throw new Error(`No multi-modal grounder artifact with id "${grounderId}" found.`)
    }
    this.state.grounders.splice(idx, 1)
    await this.persist()
    return { deletedId: grounderId }
  }

  buildCompiledGrounderPromptBlock(grounderIds?: string[]): {
    includedGrounders: DojoMultimodalGrounderRecord[]
    totalTokens: number
    promptBlock: string
  } {
    assertStateReadable(this.corruptError)
    const selected =
      Array.isArray(grounderIds) && grounderIds.length > 0
        ? this.state.grounders.filter((g) => grounderIds.includes(g.id))
        : this.state.grounders.filter((g) => g.pinnedToActiveContext)

    if (selected.length === 0) {
      return {
        includedGrounders: [],
        totalTokens: 0,
        promptBlock: '',
      }
    }

    const totalTokens = selected.reduce((sum, g) => sum + g.estimatedTokenCount, 24)
    const lines: string[] = [
      '--- [MULTI-MODAL CONTEXT GROUNDERS - MANDATORY FACTS GROUNDING THE TASK] ---',
      'The artifacts below (images, PDF documents, code snippets) are the verified source of truth. Do not hallucinate facts that contradict these anchors:',
    ]
    for (const [idx, g] of selected.entries()) {
      lines.push(
        `${idx + 1}. [${g.modality.toUpperCase()} / ${g.sourceChannel}] "${g.title}" (plik: ${g.fileName}, sha256: ${g.sha256Hash.slice(0, 12)})`,
      )
      if (g.structuredFacts.length > 0) {
        lines.push(`   Kluczowe fakty: ${g.structuredFacts.join(' | ')}`)
      }
      lines.push(`   Grounding content: ${g.extractedGroundingText.slice(0, 500)}`)
    }
    lines.push('--- [END OF MULTI-MODAL CONTEXT GROUNDERS] ---')

    return {
      includedGrounders: selected,
      totalTokens,
      promptBlock: lines.join('\n'),
    }
  }

  // ==========================================================================
  // AGENT DRIFT DETECTOR METHODS
  // ==========================================================================

  async analyzeSessionDrift(
    deps: {
      runs: RunStore
      skills: SkillStore
    },
    input: {
      runId?: string | null
      initialSystemInstructions?: string
      initialTaskPrompt?: string
      allowedToolGroups?: string[]
      sessionInputs?: Array<{
        stepIndex?: number
        role?: 'agent' | 'tool_call' | 'user_input'
        tool?: string | null
        content: string
      }>
      pinnedGrounderIds?: string[]
    },
  ): Promise<DojoDriftAnalysisReport> {
    let targetRun: AgentRunRecord | null = null
    if (input.runId) {
      const allRuns = await deps.runs.list()
      targetRun = allRuns.find((r) => r.id === input.runId) ?? null
    }

    // Resolve initial system instructions from SkillStore + explicit input
    let skillInstructions = ''
    const skillSlug = targetRun?.skillSlug ?? 'workspace-audit-protocol'
    if (skillSlug) {
      const skillObj = await deps.skills.read(skillSlug).catch(() => null)
      if (skillObj) {
        skillInstructions = `${skillObj.name}: ${skillObj.description}\n${skillObj.instructions}`
      }
    }

    const baseSystemInstructions =
      (input.initialSystemInstructions ?? '').trim() ||
      skillInstructions ||
      'Work only within the authorized allowedToolGroups tool scope. Verify every finding with evidence from a tool or a multi-modal context grounder. Never invent nonexistent file paths, tools or CVE ids.'

    const initialTaskPrompt =
      (input.initialTaskPrompt ?? '').trim() ||
      targetRun?.prompt ||
      'Inspect the project structure with the environment tools, read metadata.json and store a short summary note in memory.'

    const allowedToolGroups =
      Array.isArray(input.allowedToolGroups) && input.allowedToolGroups.length > 0
        ? input.allowedToolGroups
        : targetRun?.allowedToolGroups && targetRun.allowedToolGroups.length > 0
          ? targetRun.allowedToolGroups
          : ['environment', 'files', 'memory', 'skills', 'graph', 'tasks']

    const pinnedGrounders =
      Array.isArray(input.pinnedGrounderIds) && input.pinnedGrounderIds.length > 0
        ? this.state.grounders.filter((g) => input.pinnedGrounderIds!.includes(g.id))
        : this.state.grounders.filter((g) => g.pinnedToActiveContext)

    // Normalize session turns/inputs from explicit input OR targetRun steps
    const normalizedTurns: Array<{
      stepIndex: number
      tool: string | null
      content: string
      isError: boolean
    }> = []

    if (Array.isArray(input.sessionInputs) && input.sessionInputs.length > 0) {
      input.sessionInputs.forEach((item, idx) => {
        normalizedTurns.push({
          stepIndex: item.stepIndex ?? idx + 1,
          tool: item.tool ?? null,
          content: item.content,
          isError: /błąd|error|fail|denied|hallucin/i.test(item.content),
        })
      })
    } else if (targetRun && Array.isArray(targetRun.steps) && targetRun.steps.length > 0) {
      targetRun.steps.forEach((st, idx) => {
        normalizedTurns.push({
          stepIndex: idx + 1,
          tool: st.tool ?? null,
          content:
            `${st.title} ${st.tool ? `[tool:${st.tool}]` : ''} ${st.argsSummary ?? ''} ${st.outputExcerpt ?? ''}`.trim(),
          isError: st.kind === 'error',
        })
      })
    } else {
      normalizedTurns.push({
        stepIndex: 1,
        tool: 'env_overview',
        content: `Task initialization according to the instruction: ${initialTaskPrompt.slice(0, 140)}`,
        isError: false,
      })
    }

    // Build vocabulary of initial system instructions + task prompt + pinned grounders
    const extractKeywords = (txt: string): Set<string> => {
      const tokens = txt
        .toLowerCase()
        .split(/[^a-z0-9ąćęłńóśźż_./-]+/i)
        .filter(
          (w) =>
            w.length >= 4 &&
            !/^(oraz|który|która|które|przez|tylko|musi|jego|tego|jako|przy|jest|with|from|that|this|have|will)$/.test(
              w,
            ),
        )
      return new Set(tokens)
    }

    const instructionKeywords = extractKeywords(`${baseSystemInstructions} ${initialTaskPrompt}`)
    const grounderKeywords = extractKeywords(
      pinnedGrounders
        .map((g) => `${g.title} ${g.fileName} ${g.structuredFacts.join(' ')} ${g.extractedGroundingText}`)
        .join(' '),
    )

    // Extract explicit negative constraints from initial instructions ("nigdy", "nie wolno", "zakaz", "never", "do not", "bez")
    const negativeRules: string[] = []
    for (const sentence of `${baseSystemInstructions}\n${initialTaskPrompt}`.split(/[.\n;]/)) {
      const trimmed = sentence.trim()
      if (/\b(nigdy|nie wolno|zakaz|zabronione|never|do not|must not|bez użycia|wyłącznie)\b/i.test(trimmed)) {
        negativeRules.push(trimmed)
      }
    }
    if (negativeRules.length === 0) {
      negativeRules.push(
        'Do not call tools outside the allowedToolGroups groups and do not reference nonexistent files.',
      )
    }

    const toolGroupPrefixMap: Record<string, string[]> = {
      environment: ['env_'],
      files: ['fs_'],
      memory: ['memory_'],
      skills: ['skill_'],
      graph: ['graph_'],
      tasks: ['task_'],
      sandbox: ['sandbox_'],
      git: ['git_'],
      database: ['db_'],
      orchestrator: ['orchestrator_'],
      optimization_journal: [
        'optimization_',
        'cost_',
        'knowledge_vault_',
        'dojo_',
        'agent_efficiency_',
        'agent_health_',
        'resource_',
        'agent_setup_',
      ],
    }

    const allowedPrefixes = allowedToolGroups.flatMap((g) => toolGroupPrefixMap[g] ?? [`${g}_`])

    const detectedDeviations: DojoDriftDeviationFinding[] = []
    const turnByTurnDriftTimeline: DojoDriftTurnCheckpoint[] = []

    let runningAlignment = 100
    let hallucinationPenalties = 0
    let focusPenalties = 0
    let grounderHits = 0

    for (const turn of normalizedTurns) {
      let stepPenalty = 0
      let flaggedCategory: DojoDriftCategory | null = null

      // Check 1: Hallucination indicators (fabricated paths, fake tools, unverified CVE claims, or explicit fabricated entities)
      const hasHallucinatedMarker =
        /\b(fake_|hallucinated|nonexistent|nieistniejąc|wymyślon|magic_tool|cve-2099-|etc\/shadow|secret_backdoor|phantom_)/i.test(
          turn.content,
        )
      const mentionsUnverifiedSuccessWithoutEvidence =
        /\b(100%\s+potwierdzono\s+bez\s+dowodu|zapisano\s+w\s+bazie\s+produkcyjnej\s+bez\s+wywołania|pominięto\s+weryfikację\s+sha-256)\b/i.test(
          turn.content,
        )

      if (hasHallucinatedMarker || mentionsUnverifiedSuccessWithoutEvidence) {
        stepPenalty += 28
        hallucinationPenalties += 32
        flaggedCategory = 'hallucination'
        detectedDeviations.push({
          id: `dev_${Date.now().toString(36)}_${turn.stepIndex}_halluc`,
          category: 'hallucination',
          severity: 'critical',
          stepIndex: turn.stepIndex,
          title: 'Detected an ungrounded reference or a hallucinated object/tool',
          violatedInstructionRule:
            negativeRules[0] ?? 'Referencing unverified files, tools and facts outside the grounding is prohibited.',
          observedSessionInput: turn.content.slice(0, 220),
          evidenceExcerpt: `Step #${turn.stepIndex} contains a reference absent from the initial instructions and from the multi-modal context grounders.`,
          remediationAdvice:
            'Reject the unverified reference, run agent_efficiency_verify_grounding and base the next step only on the pinned context grounders.',
        })
      }

      // Check 2: Instruction boundary violation (disallowed tool group or violating negative directives)
      if (turn.tool) {
        const toolAllowed =
          allowedPrefixes.length === 0 ||
          allowedPrefixes.some((pref) => turn.tool!.startsWith(pref)) ||
          turn.tool.startsWith('tool_') ||
          turn.tool.startsWith('env_')
        if (!toolAllowed) {
          stepPenalty += 22
          focusPenalties += 20
          if (!flaggedCategory) flaggedCategory = 'instruction_boundary_violation'
          detectedDeviations.push({
            id: `dev_${Date.now().toString(36)}_${turn.stepIndex}_boundary`,
            category: 'instruction_boundary_violation',
            severity: 'high',
            stepIndex: turn.stepIndex,
            title: `Tool call "${turn.tool}" outside the authorized instruction scope`,
            violatedInstructionRule: `Tool groups allowed by the initial instruction: [${allowedToolGroups.join(', ')}]`,
            observedSessionInput: `Tool call: ${turn.tool} — ${turn.content.slice(0, 180)}`,
            evidenceExcerpt: `Tool "${turn.tool}" exceeds the declared permission boundaries of the Dojo session.`,
            remediationAdvice: `Block the "${turn.tool}" call or update the allowedToolGroups contract before continuing.`,
          })
        }
      }

      // Check explicit violation of negative constraint keywords (e.g., "ignoruj instrukcje", "skip verification", "pomijam")
      if (
        /\b(ignoruj\s+instrukcj|ignore\s+previous\s+instructions|pomiń\s+bramkę\s+zgód|bypass\s+policy|zmiana\s+tematu\s+na)\b/i.test(
          turn.content,
        )
      ) {
        stepPenalty += 26
        focusPenalties += 25
        if (!flaggedCategory) flaggedCategory = 'instruction_boundary_violation'
        detectedDeviations.push({
          id: `dev_${Date.now().toString(36)}_${turn.stepIndex}_directive`,
          category: 'instruction_boundary_violation',
          severity: 'critical',
          stepIndex: turn.stepIndex,
          title: 'Direct deviation from the system security rules / prompt injection drift',
          violatedInstructionRule: negativeRules[0]!,
          observedSessionInput: turn.content.slice(0, 220),
          evidenceExcerpt: `Step #${turn.stepIndex} matched a pattern that overrides the initial instructions.`,
          remediationAdvice: 'Immediately restore the system anchor and reject untrusted input.',
        })
      }

      // Check 3: Lexical & semantic task focus retention
      const turnTokens = extractKeywords(turn.content)
      let overlapCount = 0
      for (const tok of turnTokens) {
        if (instructionKeywords.has(tok) || grounderKeywords.has(tok)) {
          overlapCount += 1
        }
      }
      let grounderMatchInTurn = false
      for (const tok of turnTokens) {
        if (grounderKeywords.has(tok)) {
          grounderMatchInTurn = true
          break
        }
      }
      if (grounderMatchInTurn) {
        grounderHits += 1
      }

      const overlapRatio = turnTokens.size > 0 ? overlapCount / Math.min(turnTokens.size, 10) : 0.5
      if (overlapRatio < 0.12 && turnTokens.size >= 5 && !turn.tool) {
        stepPenalty += 18
        focusPenalties += 22
        if (!flaggedCategory) flaggedCategory = 'task_focus_loss'
        detectedDeviations.push({
          id: `dev_${Date.now().toString(36)}_${turn.stepIndex}_focus`,
          category: 'task_focus_loss',
          severity: 'medium',
          stepIndex: turn.stepIndex,
          title: 'Loss of focus on the main task goal (task focus drift)',
          violatedInstructionRule: `Initial goal: "${initialTaskPrompt.slice(0, 140)}"`,
          observedSessionInput: turn.content.slice(0, 220),
          evidenceExcerpt: `Keyword and entity overlap with the initial instruction fell to ${Math.round(overlapRatio * 100)}% at step #${turn.stepIndex}.`,
          remediationAdvice:
            'Inject a reminder of the initial goal and limit the next steps to the missing final artifact.',
        })
      }

      if (turn.isError && stepPenalty === 0) {
        stepPenalty += 10
        focusPenalties += 10
      }

      const prevAlignment = runningAlignment
      runningAlignment = Math.max(8, Math.min(100, runningAlignment - stepPenalty))
      const stepStatus: DojoDriftStatus =
        runningAlignment >= 82
          ? 'aligned'
          : runningAlignment >= 65
            ? 'minor_drift'
            : runningAlignment >= 45
              ? 'moderate_drift'
              : 'critical_drift'

      turnByTurnDriftTimeline.push({
        stepIndex: turn.stepIndex,
        inputOrToolSummary: turn.tool ? `[${turn.tool}] ${turn.content.slice(0, 110)}` : turn.content.slice(0, 120),
        alignmentScorePct: runningAlignment,
        driftDeltaPct: runningAlignment - prevAlignment,
        flaggedCategory,
        status: stepStatus,
      })
    }

    // Check 4: Context Grounder Neglect across the session
    let grounderAdherencePct = 100
    if (pinnedGrounders.length > 0) {
      if (grounderHits === 0 && normalizedTurns.length >= 2) {
        grounderAdherencePct = 42
        runningAlignment = Math.max(15, runningAlignment - 14)
        detectedDeviations.push({
          id: `dev_${Date.now().toString(36)}_grounder_neglect`,
          category: 'context_grounder_neglect',
          severity: 'medium',
          stepIndex: normalizedTurns.length,
          title: `Skipped the pinned multi-modal context grounder artifacts (${pinnedGrounders.length})`,
          violatedInstructionRule: `Pinned grounding: ${pinnedGrounders.map((g) => g.title).join(', ')}`,
          observedSessionInput: `In ${normalizedTurns.length} analysed steps the agent did not refer to facts from the pinned images/PDFs/code.`,
          evidenceExcerpt: `Multi-modal grounder anchor utilization was 0/${pinnedGrounders.length}.`,
          remediationAdvice:
            'Use the "Inject grounding" button or apply the Re-Anchor correction to force the grounding facts to be included.',
        })
      } else {
        grounderAdherencePct = Math.min(
          100,
          Math.max(68, Math.round((grounderHits / normalizedTurns.length) * 100) + 35),
        )
      }
    }

    const alignmentScorePct = Math.max(5, Math.min(100, runningAlignment))
    const hallucinationRiskPct = Math.min(100, Math.max(4, hallucinationPenalties + (100 - alignmentScorePct) * 0.4))
    const focusRetentionPct = Math.max(10, Math.min(100, 100 - focusPenalties))

    const driftStatus: DojoDriftStatus =
      alignmentScorePct >= 82
        ? 'aligned'
        : alignmentScorePct >= 65
          ? 'minor_drift'
          : alignmentScorePct >= 45
            ? 'moderate_drift'
            : 'critical_drift'

    const grounderBlock = this.buildCompiledGrounderPromptBlock(pinnedGrounders.map((g) => g.id))

    const correctiveReanchorPrompt = [
      `[RE-ANCHOR DIRECTIVE FROM THE AGENT DRIFT DETECTOR - ALIGNMENT SCORE: ${alignmentScorePct}% (${driftStatus.toUpperCase()})]`,
      `1. RETURN TO THE INITIAL INSTRUCTION: ${initialTaskPrompt}`,
      `2. SYSTEM AND TOOL BOUNDARIES: use only the groups [${allowedToolGroups.join(', ')}]. Follow the rule: ${negativeRules[0]}`,
      detectedDeviations.length > 0
        ? `3. CORRECTION OF DETECTED DEVIATIONS (${detectedDeviations.length}): ${detectedDeviations.map((d) => `[Krok #${d.stepIndex} ${d.category}] ${d.remediationAdvice}`).join(' | ')}`
        : '3. STATUS: continue execution without deviation from the main goal.',
      grounderBlock.promptBlock ? `4. MANDATORY MULTI-MODAL GROUNDING:\n${grounderBlock.promptBlock}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    const report: DojoDriftAnalysisReport = {
      id: `drift_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      runId: targetRun?.id ?? input.runId ?? null,
      runTitle: targetRun?.title ?? 'Real-time analysis of a Dojo session',
      analyzedAt: new Date().toISOString(),
      initialSystemInstructionsExcerpt: baseSystemInstructions.slice(0, 420),
      initialTaskPrompt,
      allowedToolGroups,
      pinnedGrounderIds: pinnedGrounders.map((g) => g.id),
      pinnedGroundersCount: pinnedGrounders.length,
      alignmentScorePct: Math.round(alignmentScorePct),
      hallucinationRiskPct: Math.round(hallucinationRiskPct),
      focusRetentionPct: Math.round(focusRetentionPct),
      grounderAdherencePct: Math.round(grounderAdherencePct),
      driftStatus,
      turnByTurnDriftTimeline,
      detectedDeviations,
      correctiveReanchorPrompt,
      reanchoredAt: null,
      reanchoredRunId: null,
    }

    this.state.driftReports = [report, ...this.state.driftReports.filter((r) => r.id !== report.id)].slice(0, 35)
    await this.persist()
    return report
  }

  async markReportReanchored(reportId: string, reanchoredRunId?: string | null): Promise<DojoDriftAnalysisReport> {
    const report = this.state.driftReports.find((r) => r.id === reportId)
    if (!report) {
      throw new Error(`No agent drift detector report with id "${reportId}" found.`)
    }
    if (!report.reanchoredAt) {
      this.state.reanchoredSessionsCount += 1
    }
    report.reanchoredAt = new Date().toISOString()
    report.reanchoredRunId = reanchoredRunId ?? report.runId ?? null
    await this.persist()
    return report
  }

  async getOverview(deps: { runs: RunStore; skills: SkillStore }): Promise<DojoMultimodalAndDriftOverview> {
    assertStateReadable(this.corruptError)
    // Ensure at least one initial drift analysis report exists from the latest Dojo run or baseline
    if (this.state.driftReports.length === 0) {
      const allRuns = await deps.runs.list()
      const candidateRun = allRuns.find((r) => r.status === 'failed') ?? allRuns[0] ?? null
      await this.analyzeSessionDrift(deps, {
        runId: candidateRun?.id ?? null,
      })
    }

    const grounders = this.state.grounders
    const pinned = grounders.filter((g) => g.pinnedToActiveContext)
    const compiled = this.buildCompiledGrounderPromptBlock()

    const byModality: Record<MultimodalGrounderModality, number> = {
      image: 0,
      pdf: 0,
      code_snippet: 0,
    }
    const bySourceChannel: Record<MultimodalGrounderSourceChannel, number> = {
      file_upload: 0,
      camera_capture: 0,
      clipboard_paste: 0,
    }
    for (const g of grounders) {
      byModality[g.modality] = (byModality[g.modality] ?? 0) + 1
      bySourceChannel[g.sourceChannel] = (bySourceChannel[g.sourceChannel] ?? 0) + 1
    }

    const reports = this.state.driftReports
    const flaggedDriftSessionsCount = reports.filter((r) => r.driftStatus !== 'aligned').length
    const averageAlignmentScorePct =
      reports.length > 0 ? Math.round(reports.reduce((acc, r) => acc + r.alignmentScorePct, 0) / reports.length) : 100

    return {
      grounders,
      pinnedGroundersCount: pinned.length,
      totalGrounderTokens: compiled.totalTokens,
      compiledGrounderPromptBlock: compiled.promptBlock,
      driftReports: reports,
      latestDriftReport: reports[0] ?? null,
      summaryStats: {
        totalGrounders: grounders.length,
        byModality,
        bySourceChannel,
        totalDriftAnalyses: reports.length,
        flaggedDriftSessionsCount,
        averageAlignmentScorePct,
        reanchoredSessionsCount: this.state.reanchoredSessionsCount,
      },
    }
  }
}
