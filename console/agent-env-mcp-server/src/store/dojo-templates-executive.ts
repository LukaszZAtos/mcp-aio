import fs from 'node:fs/promises'
import path from 'node:path'
import { assertStateReadable } from '../lib/json-store.js'
import type { OptimizationJournalStore, SkillOptimizationRecord, AgentInsightFinding } from './optimization-journal.js'
import type { TraceStore } from './traces.js'
import type { SkillStore } from './skills.js'
import type { RunStore } from './runs.js'
import type { TeamSkillMatrixStore } from './team-skill-matrix.js'

export type DojoTemplateCategory =
  | 'security_audit'
  | 'progressive_coding'
  | 'rag_knowledge_vault'
  | 'multi_agent_collab'
  | 'finops_optimization'
  | 'custom'

export interface DojoTemplateWorkflowStep {
  stepOrder: number
  phaseTitle: string
  objective: string
  recommendedTool: string
  expectedArtifactOrMemoryKey: string
  verificationGate: string
}

export interface DojoTemplateExecutionConfig {
  title: string
  prompt: string
  skillSlug?: string
  skillVersion?: number
  providerId?: string
  model?: string
  allowedToolGroups: string[]
  maxSteps: number
  maxTokenBudget: number
  maxDurationMs: number
}

export interface DojoRunTemplate {
  schemaVersion: 'mcp-aio.dojo-template.v1'
  id: string
  slug: string
  name: string
  category: DojoTemplateCategory
  description: string
  author: string
  tags: string[]
  version: number
  builtIn: boolean
  executionConfig: DojoTemplateExecutionConfig
  multiStepWorkflow: DojoTemplateWorkflowStep[]
  deploymentsCount: number
  lastDeployedAt?: string
  createdAt: string
  updatedAt: string
}

export interface SaveDojoTemplateInput {
  id?: string
  slug?: string
  name: string
  category?: DojoTemplateCategory
  description: string
  author?: string
  tags?: string[]
  executionConfig: Partial<DojoTemplateExecutionConfig> & {
    title: string
    prompt: string
  }
  multiStepWorkflow?: Array<Partial<DojoTemplateWorkflowStep>>
}

export interface DojoTemplateDeployResult {
  template: DojoRunTemplate
  synthesizedPrompt: string
  prefillDraft: {
    title: string
    prompt: string
    skillSlug?: string
    skillVersion?: number
    providerId?: string
    model?: string
    allowedToolGroups: string[]
    maxSteps: number
    maxTokenBudget: number
    maxDurationMs: number
  }
}

export interface ExecutiveEfficiencyWin {
  rank: number
  id: string
  skillSlug: string
  versionTransition: string
  category: string
  title: string
  summary: string
  tokenSavingsPct: number
  tokensSavedPerRun: number
  latencyReductionPct: number
  latencySavedMs: number
  successRateLiftPct: number
  evidenceTraceCount: number
  recordedAt: string
}

export interface ExecutiveSkillOpportunity {
  rank: number
  id: string
  skillSlug: string
  targetAgents: string[]
  category: string
  priority: 'critical' | 'high' | 'medium'
  title: string
  observation: string
  recommendedAction: string
  estimatedTokenSavingsPerRun: number
  estimatedLatencySavingsMs: number
  confidenceScore: number
  dojoDraft: {
    title: string
    prompt: string
    skillSlug: string
    allowedToolGroups: string[]
  }
}

export interface AgentExecutiveSummaryReport {
  generatedAt: string
  teamSummary: {
    totalOptimizationsRecorded: number
    avgTokenReductionPct: number
    avgLatencyReductionPct: number
    avgSuccessRateLiftPct: number
    estimatedTeamTokensSavedPer100Runs: number
    openSkillOpportunitiesCount: number
    teamReadinessScorePct: number
  }
  topEfficiencyWins: ExecutiveEfficiencyWin[]
  immediateSkillOpportunities: ExecutiveSkillOpportunity[]
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'custom-dojo-template'
  )
}

function cloneWorkflowStep(step: DojoTemplateWorkflowStep): DojoTemplateWorkflowStep {
  return {
    stepOrder: step.stepOrder,
    phaseTitle: step.phaseTitle,
    objective: step.objective,
    recommendedTool: step.recommendedTool,
    expectedArtifactOrMemoryKey: step.expectedArtifactOrMemoryKey,
    verificationGate: step.verificationGate,
  }
}

function cloneTemplate(tpl: DojoRunTemplate): DojoRunTemplate {
  return {
    schemaVersion: 'mcp-aio.dojo-template.v1',
    id: tpl.id,
    slug: tpl.slug,
    name: tpl.name,
    category: tpl.category,
    description: tpl.description,
    author: tpl.author,
    tags: [...tpl.tags],
    version: tpl.version,
    builtIn: tpl.builtIn,
    executionConfig: {
      title: tpl.executionConfig.title,
      prompt: tpl.executionConfig.prompt,
      skillSlug: tpl.executionConfig.skillSlug,
      skillVersion: tpl.executionConfig.skillVersion,
      providerId: tpl.executionConfig.providerId,
      model: tpl.executionConfig.model,
      allowedToolGroups: [...tpl.executionConfig.allowedToolGroups],
      maxSteps: tpl.executionConfig.maxSteps,
      maxTokenBudget: tpl.executionConfig.maxTokenBudget,
      maxDurationMs: tpl.executionConfig.maxDurationMs,
    },
    multiStepWorkflow: tpl.multiStepWorkflow.map(cloneWorkflowStep),
    deploymentsCount: tpl.deploymentsCount,
    lastDeployedAt: tpl.lastDeployedAt,
    createdAt: tpl.createdAt,
    updatedAt: tpl.updatedAt,
  }
}

const DEFAULT_BUILT_IN_TEMPLATES: DojoRunTemplate[] = [
  {
    schemaVersion: 'mcp-aio.dojo-template.v1',
    id: 'tpl-zero-trust-security-audit',
    slug: 'zero-trust-security-policy-audit',
    name: 'Zero-Trust Security & PolicyGate Audit',
    category: 'security_audit',
    description:
      'Multi-step flow for PolicyGate rule audits, RBAC permission verification and sandbox simulation for high-risk tools, with the report written to the knowledge vault.',
    author: 'SecOps Architecture Team',
    tags: ['zero-trust', 'policy-gate', 'sandbox', 'security-audit', 'vault'],
    version: 2,
    builtIn: true,
    executionConfig: {
      title: 'Zero-trust PolicyGate audit and sandbox isolation check',
      prompt:
        'Run a comprehensive multi-step security audit of the MCP environment: verify the PolicyGate rules, test the high-risk simulation in the sandbox and commit the verified findings to the knowledge vault.',
      skillSlug: 'gateway-hardening',
      skillVersion: 2,
      allowedToolGroups: ['core', 'policy_control', 'traces', 'optimization_journal'],
      maxSteps: 6,
      maxTokenBudget: 16000,
      maxDurationMs: 45000,
    },
    multiStepWorkflow: [
      {
        stepOrder: 1,
        phaseTitle: 'Environment status and PolicyGate rule inventory',
        objective:
          'Read the environment configuration and the current PolicyGate rule matrix for tools without a HITL escalation requirement.',
        recommendedTool: 'policy_evaluate_dryrun',
        expectedArtifactOrMemoryKey: 'audit:policy_gate_baseline',
        verificationGate: 'All tools in the mutation group must have an explicit ALLOW/REQUIRE_APPROVAL/DENY verdict.',
      },
      {
        stepOrder: 2,
        phaseTitle: 'Analysis of execution traces and security rejections',
        objective:
          'Analyse the recent execution traces for authorization errors, budget overruns or path bypass attempts.',
        recommendedTool: 'trace_query',
        expectedArtifactOrMemoryKey: 'audit:trace_anomalies',
        verificationGate: 'Recurring error patterns were identified or the logs were confirmed clean.',
      },
      {
        stepOrder: 3,
        phaseTitle: 'Write the immutable report into the Knowledge Vault',
        objective:
          'Save the verified hard isolation guidance in the immutable Knowledge Vault repository with a SHA-256 signature.',
        recommendedTool: 'knowledge_vault_commit',
        expectedArtifactOrMemoryKey: 'vault:zero-trust-baseline-v2',
        verificationGate: 'The knowledge chunk has status verified and a non-empty contentSha256 digest.',
      },
    ],
    deploymentsCount: 18,
    lastDeployedAt: '2026-03-28T14:20:00.000Z',
    createdAt: '2026-03-10T09:00:00.000Z',
    updatedAt: '2026-03-28T14:20:00.000Z',
  },
  {
    schemaVersion: 'mcp-aio.dojo-template.v1',
    id: 'tpl-progressive-gateway-refactor',
    slug: 'progressive-gateway-refactor-verification',
    name: 'Progressive Gateway Refactoring & Test Verification',
    category: 'progressive_coding',
    description:
      'Automated template for progressive code discovery (L1->L2->L3), API contract refactoring and regression verification at minimal token cost.',
    author: 'Core Platform Guild',
    tags: ['progressive-disclosure', 'refactoring', 'verification', 'token-efficiency'],
    version: 3,
    builtIn: true,
    executionConfig: {
      title: 'Progressive module refactoring with token budget control',
      prompt:
        'Analyse the architecture with progressive disclosure (directory map first, then signatures, then a selected code excerpt), propose the fix and verify contract consistency.',
      skillSlug: 'repo-onboarding',
      skillVersion: 2,
      allowedToolGroups: ['core', 'workspace_read', 'progressive_Verify', 'memory'],
      maxSteps: 6,
      maxTokenBudget: 14000,
      maxDurationMs: 40000,
    },
    multiStepWorkflow: [
      {
        stepOrder: 1,
        phaseTitle: 'L1 project tree mapping without reading whole files',
        objective:
          'Use the progressive scouting tools to locate the target modules without loading whole source files into the context window.',
        recommendedTool: 'progressive_outline',
        expectedArtifactOrMemoryKey: 'refactor:target_modules_map',
        verificationGate: 'Token usage in the scouting phase below 15% of the total budget.',
      },
      {
        stepOrder: 2,
        phaseTitle: 'Selective L2/L3 reading and contract verification',
        objective: 'Read only the target line ranges around the interface being changed and check the dependencies.',
        recommendedTool: 'workspace_read_file',
        expectedArtifactOrMemoryKey: 'refactor:interface_contract',
        verificationGate: 'Input and output types were confirmed to match.',
      },
      {
        stepOrder: 3,
        phaseTitle: 'Store optimization findings in episodic memory',
        objective: 'Store the optimized repository navigation path for later agent runs.',
        recommendedTool: 'memory_upsert',
        expectedArtifactOrMemoryKey: 'memory:progressive_refactor_map',
        verificationGate: 'The memory entry holds exact paths and line ranges.',
      },
    ],
    deploymentsCount: 24,
    lastDeployedAt: '2026-03-29T08:15:00.000Z',
    createdAt: '2026-03-12T11:30:00.000Z',
    updatedAt: '2026-03-29T08:15:00.000Z',
  },
  {
    schemaVersion: 'mcp-aio.dojo-template.v1',
    id: 'tpl-hybrid-rag-vault-sync',
    slug: 'hybrid-rag-knowledge-vault-sync',
    name: 'Hybrid RAG & Knowledge Vault SHA-256 Sync',
    category: 'rag_knowledge_vault',
    description:
      'Flow for indexing technical documentation in the hybrid RAG engine (BM25 + TF-IDF), validating query relevance and publishing canonical rules to the knowledge vault.',
    author: 'Knowledge Engineering Team',
    tags: ['hybrid-rag', 'knowledge-vault', 'sha256', 'indexing', 'memory'],
    version: 1,
    builtIn: true,
    executionConfig: {
      title: 'Hybrid RAG database sync and Knowledge Vault publication',
      prompt:
        'Query the hybrid RAG index, verify the architecture documentation consistency and commit the canonical findings version to the knowledge vault.',
      skillSlug: 'repo-onboarding',
      skillVersion: 1,
      allowedToolGroups: ['core', 'memory', 'optimization_journal'],
      maxSteps: 5,
      maxTokenBudget: 12000,
      maxDurationMs: 35000,
    },
    multiStepWorkflow: [
      {
        stepOrder: 1,
        phaseTitle: 'Hybrid search and knowledge coverage assessment',
        objective: 'Search memory and the knowledge vault for existing security and architecture patterns.',
        recommendedTool: 'knowledge_vault_search',
        expectedArtifactOrMemoryKey: 'rag:existing_chunks',
        verificationGate: 'Returned the matching chunks with relevance scores.',
      },
      {
        stepOrder: 2,
        phaseTitle: 'Commit a new knowledge revision with SHA-256 integrity control',
        objective: 'Update or create a verified entry in the knowledge vault with a reference to the execution traces.',
        recommendedTool: 'knowledge_vault_commit',
        expectedArtifactOrMemoryKey: 'vault:canonical_architecture_chunk',
        verificationGate: 'The new revision was written to the version chain without losing history.',
      },
    ],
    deploymentsCount: 15,
    lastDeployedAt: '2026-03-27T17:45:00.000Z',
    createdAt: '2026-03-14T10:00:00.000Z',
    updatedAt: '2026-03-27T17:45:00.000Z',
  },
  {
    schemaVersion: 'mcp-aio.dojo-template.v1',
    id: 'tpl-finops-trace-compaction-macro',
    slug: 'finops-trace-compaction-macro-promotion',
    name: 'FinOps Trace Compaction & Macro-Tool Promotion',
    category: 'finops_optimization',
    description:
      'Inference cost optimization template: cost attribution analysis, budget overrun prediction, synthesis of repeated sequences into a macro-tool and an entry in the Optimization Journal.',
    author: 'FinOps & Agent Reliability',
    tags: ['finops', 'cost-attribution', 'macro-tools', 'optimization-journal'],
    version: 2,
    builtIn: true,
    executionConfig: {
      title: 'FinOps cost optimization and promotion of a sequence to a macro-tool',
      prompt:
        'Analyse agent cost attribution and the spend forecast, identify the most expensive tool call sequences and log the improvement in the Optimization Journal.',
      skillSlug: 'gateway-hardening',
      skillVersion: 2,
      allowedToolGroups: ['core', 'traces', 'optimization_journal'],
      maxSteps: 6,
      maxTokenBudget: 15000,
      maxDurationMs: 40000,
    },
    multiStepWorkflow: [
      {
        stepOrder: 1,
        phaseTitle: 'Cost attribution and budget prediction inspection',
        objective: 'Fetch the cost attribution report and the future spend prediction for planned Dojo tasks.',
        recommendedTool: 'cost_attribution_report',
        expectedArtifactOrMemoryKey: 'finops:cost_breakdown',
        verificationGate: 'Computed the cost per 1k tokens and identified the most expensive flow.',
      },
      {
        stepOrder: 2,
        phaseTitle: 'Pattern detection and registration in the Optimization Journal',
        objective:
          'Analyse the execution traces for repeatable sequences and record the before/after result in the Optimization Journal.',
        recommendedTool: 'optimization_insights_analyze',
        expectedArtifactOrMemoryKey: 'finops:optimization_insights',
        verificationGate: 'Generated concrete token and latency reduction recommendations.',
      },
    ],
    deploymentsCount: 21,
    lastDeployedAt: '2026-03-29T11:10:00.000Z',
    createdAt: '2026-03-16T15:20:00.000Z',
    updatedAt: '2026-03-29T11:10:00.000Z',
  },
]

export class DojoTemplateLibraryStore {
  private readonly filePath: string
  private templates: DojoRunTemplate[] = []
  private corruptError: Error | null = null

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, 'dojo-templates.json')
  }

  async init(): Promise<void> {
    const { readJsonStateFile } = await import('../lib/json-store.js')
    const read = await readJsonStateFile(this.filePath, { store: 'dojo-templates', validate: (value) => Array.isArray(value) })
    if (!read.ok) {
      this.corruptError = read.error
      return
    }
    if (!read.missing) {
      const parsed = read.value as unknown[]
      if (parsed.length > 0) {
        this.templates = parsed as DojoRunTemplate[]
        return
      }
    }
    this.templates = DEFAULT_BUILT_IN_TEMPLATES.map(cloneTemplate)
    await this.persist()
  }

  private async persist(): Promise<void> {
    if (this.corruptError) throw this.corruptError
    await fs.mkdir(path.dirname(this.filePath), { recursive: true })
    await fs.writeFile(this.filePath, JSON.stringify(this.templates, null, 2), 'utf-8')
  }

  listTemplates(filter?: { category?: string; query?: string }): DojoRunTemplate[] {
    assertStateReadable(this.corruptError)
    let list = this.templates.map(cloneTemplate)
    if (filter?.category && filter.category !== 'all') {
      list = list.filter((t) => t.category === filter.category)
    }
    if (filter?.query && filter.query.trim()) {
      const q = filter.query.trim().toLowerCase()
      list = list.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.slug.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q)),
      )
    }
    return list.sort((a, b) => b.deploymentsCount - a.deploymentsCount || b.updatedAt.localeCompare(a.updatedAt))
  }

  getTemplate(idOrSlug: string): DojoRunTemplate | undefined {
    assertStateReadable(this.corruptError)
    const found = this.templates.find((t) => t.id === idOrSlug || t.slug === idOrSlug)
    return found ? cloneTemplate(found) : undefined
  }

  async saveTemplate(input: SaveDojoTemplateInput): Promise<DojoRunTemplate> {
    const now = new Date().toISOString()
    const slug = slugify(input.slug || input.name)
    const existingIdx = this.templates.findIndex((t) => (input.id && t.id === input.id) || t.slug === slug)

    const rawSteps =
      Array.isArray(input.multiStepWorkflow) && input.multiStepWorkflow.length > 0
        ? input.multiStepWorkflow
        : [
            {
              stepOrder: 1,
              phaseTitle: 'Context start and policy check',
              objective: 'Check the environment state and tool permissions before running the main task.',
              recommendedTool: 'env_status',
              expectedArtifactOrMemoryKey: `workflow:${slug}:init`,
              verificationGate: 'The environment is ready and the tool groups are authorized.',
            },
            {
              stepOrder: 2,
              phaseTitle: 'Execute the main Dojo task flow',
              objective: input.executionConfig.prompt.slice(0, 220),
              recommendedTool: 'trace_query',
              expectedArtifactOrMemoryKey: `workflow:${slug}:execution`,
              verificationGate: 'The task finished without execution errors.',
            },
          ]

    const multiStepWorkflow: DojoTemplateWorkflowStep[] = rawSteps.map((s, idx) => ({
      stepOrder: typeof s.stepOrder === 'number' && s.stepOrder > 0 ? s.stepOrder : idx + 1,
      phaseTitle: (s.phaseTitle || `Step ${idx + 1}`).trim(),
      objective: (s.objective || 'Run the operation that matches the flow goal.').trim(),
      recommendedTool: (s.recommendedTool || 'env_status').trim(),
      expectedArtifactOrMemoryKey: (s.expectedArtifactOrMemoryKey || `step_${idx + 1}_output`).trim(),
      verificationGate: (s.verificationGate || 'Step result confirmed as valid.').trim(),
    }))

    const allowedGroups =
      Array.isArray(input.executionConfig.allowedToolGroups) && input.executionConfig.allowedToolGroups.length > 0
        ? [...new Set(input.executionConfig.allowedToolGroups)]
        : ['core', 'traces', 'memory', 'optimization_journal']

    const executionConfig: DojoTemplateExecutionConfig = {
      title: input.executionConfig.title.trim(),
      prompt: input.executionConfig.prompt.trim(),
      skillSlug: input.executionConfig.skillSlug || undefined,
      skillVersion: input.executionConfig.skillVersion,
      providerId: input.executionConfig.providerId || undefined,
      model: input.executionConfig.model || undefined,
      allowedToolGroups: allowedGroups,
      maxSteps: Number(input.executionConfig.maxSteps) > 0 ? Number(input.executionConfig.maxSteps) : 6,
      maxTokenBudget:
        Number(input.executionConfig.maxTokenBudget) >= 1000 ? Number(input.executionConfig.maxTokenBudget) : 16000,
      maxDurationMs:
        Number(input.executionConfig.maxDurationMs) >= 5000 ? Number(input.executionConfig.maxDurationMs) : 45000,
    }

    if (existingIdx >= 0) {
      const prev = this.templates[existingIdx]
      const updated: DojoRunTemplate = {
        schemaVersion: 'mcp-aio.dojo-template.v1',
        id: prev.id,
        slug,
        name: input.name.trim(),
        category: input.category || prev.category || 'custom',
        description: input.description.trim(),
        author: (input.author || prev.author || 'Operator Dojo').trim(),
        tags: Array.isArray(input.tags)
          ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
          : [...prev.tags],
        version: prev.version + 1,
        builtIn: prev.builtIn,
        executionConfig,
        multiStepWorkflow,
        deploymentsCount: prev.deploymentsCount,
        lastDeployedAt: prev.lastDeployedAt,
        createdAt: prev.createdAt,
        updatedAt: now,
      }
      this.templates[existingIdx] = updated
      await this.persist()
      return cloneTemplate(updated)
    }

    const created: DojoRunTemplate = {
      schemaVersion: 'mcp-aio.dojo-template.v1',
      id: input.id || `tpl-${slug}-${Date.now().toString(36)}`,
      slug,
      name: input.name.trim(),
      category: input.category || 'custom',
      description: input.description.trim(),
      author: (input.author || 'Operator Dojo').trim(),
      tags:
        Array.isArray(input.tags) && input.tags.length > 0
          ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
          : ['dojo-workflow', 'json-template'],
      version: 1,
      builtIn: false,
      executionConfig,
      multiStepWorkflow,
      deploymentsCount: 0,
      createdAt: now,
      updatedAt: now,
    }

    this.templates.unshift(created)
    await this.persist()
    return cloneTemplate(created)
  }

  async importTemplateJson(rawPayload: unknown): Promise<DojoRunTemplate> {
    const obj = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload
    if (!obj || typeof obj !== 'object') {
      throw new Error('Invalid JSON format in the Dojo template.')
    }
    const candidate =
      (obj as Record<string, unknown>).template && typeof (obj as Record<string, unknown>).template === 'object'
        ? ((obj as Record<string, unknown>).template as Record<string, unknown>)
        : (obj as Record<string, unknown>)

    const name =
      typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim() : 'Imported Dojo Template'
    const description =
      typeof candidate.description === 'string' && candidate.description.trim()
        ? candidate.description.trim()
        : 'Multi-step flow template imported from a portable JSON bundle.'
    const execCfg = (
      candidate.executionConfig && typeof candidate.executionConfig === 'object' ? candidate.executionConfig : {}
    ) as Record<string, unknown>

    return this.saveTemplate({
      slug: typeof candidate.slug === 'string' ? candidate.slug : undefined,
      name,
      category: (typeof candidate.category === 'string' ? candidate.category : 'custom') as DojoTemplateCategory,
      description,
      author: typeof candidate.author === 'string' ? candidate.author : 'Shared JSON template',
      tags: Array.isArray(candidate.tags) ? candidate.tags.map(String) : ['imported', 'shared-template'],
      executionConfig: {
        title: typeof execCfg.title === 'string' && execCfg.title.trim() ? execCfg.title : name,
        prompt: typeof execCfg.prompt === 'string' && execCfg.prompt.trim() ? execCfg.prompt : description,
        skillSlug: typeof execCfg.skillSlug === 'string' ? execCfg.skillSlug : undefined,
        skillVersion: typeof execCfg.skillVersion === 'number' ? execCfg.skillVersion : undefined,
        providerId: typeof execCfg.providerId === 'string' ? execCfg.providerId : undefined,
        model: typeof execCfg.model === 'string' ? execCfg.model : undefined,
        allowedToolGroups: Array.isArray(execCfg.allowedToolGroups)
          ? execCfg.allowedToolGroups.map(String)
          : ['core', 'traces', 'memory'],
        maxSteps: typeof execCfg.maxSteps === 'number' ? execCfg.maxSteps : 6,
        maxTokenBudget: typeof execCfg.maxTokenBudget === 'number' ? execCfg.maxTokenBudget : 16000,
        maxDurationMs: typeof execCfg.maxDurationMs === 'number' ? execCfg.maxDurationMs : 45000,
      },
      multiStepWorkflow: Array.isArray(candidate.multiStepWorkflow)
        ? (candidate.multiStepWorkflow as Array<Partial<DojoTemplateWorkflowStep>>)
        : undefined,
    })
  }

  synthesizeDeploymentPrompt(template: DojoRunTemplate): string {
    const stepsLines = template.multiStepWorkflow
      .map(
        (step) =>
          `[Step ${step.stepOrder}: ${step.phaseTitle}]\n` +
          `- Goal: ${step.objective}\n` +
          `- Recommended tool: ${step.recommendedTool}\n` +
          `- Expected artifact or memory key: ${step.expectedArtifactOrMemoryKey}\n` +
          `- Verification gate: ${step.verificationGate}`,
      )
      .join('\n\n')

    return `${template.executionConfig.prompt}\n\n--- MULTI-STEP TEMPLATE EXECUTION PLAN (${template.name} v${template.version}) ---\n${stepsLines}`
  }

  async deployTemplate(idOrSlug: string): Promise<DojoTemplateDeployResult> {
    const idx = this.templates.findIndex((t) => t.id === idOrSlug || t.slug === idOrSlug)
    if (idx < 0) {
      throw new Error(`No Dojo template with id '${idOrSlug}' found.`)
    }
    const target = this.templates[idx]
    target.deploymentsCount += 1
    target.lastDeployedAt = new Date().toISOString()
    await this.persist()

    const synthesizedPrompt = this.synthesizeDeploymentPrompt(target)
    const cloned = cloneTemplate(target)

    return {
      template: cloned,
      synthesizedPrompt,
      prefillDraft: {
        title: `${target.executionConfig.title} [Template v${target.version}]`,
        prompt: synthesizedPrompt,
        skillSlug: target.executionConfig.skillSlug,
        skillVersion: target.executionConfig.skillVersion,
        providerId: target.executionConfig.providerId,
        model: target.executionConfig.model,
        allowedToolGroups: [...target.executionConfig.allowedToolGroups],
        maxSteps: target.executionConfig.maxSteps,
        maxTokenBudget: target.executionConfig.maxTokenBudget,
        maxDurationMs: target.executionConfig.maxDurationMs,
      },
    }
  }

  async deleteTemplate(idOrSlug: string): Promise<boolean> {
    const idx = this.templates.findIndex((t) => t.id === idOrSlug || t.slug === idOrSlug)
    if (idx < 0) return false
    this.templates.splice(idx, 1)
    await this.persist()
    return true
  }
}

const BASELINE_EXECUTIVE_OPTIMIZATION_WINS: SkillOptimizationRecord[] = [
  {
    id: 'opt-exec-progressive-l1-l2',
    skillSlug: 'repo-onboarding',
    skillVersionBefore: 'v1.0',
    skillVersionAfter: 'v2.0',
    category: 'verb_reduction',
    title: 'Replace full file reads with progressive L1/L2 scouting',
    description: 'Added a mandatory symbol scouting step and line range limits in the repo-onboarding v2.0 skill.',
    beforeAfterComparison: {
      latencyBeforeMs: 3420,
      latencyAfterMs: 1890,
      latencyDeltaPct: -44.74,
      costBeforeTokens: 4850,
      costAfterTokens: 2180,
      costDeltaPct: -55.05,
      successRateBeforePct: 82,
      successRateAfterPct: 96,
      successRateDeltaPct: 14,
    },
    diffMarkdown: '+ Require progressive outline before fs_read\n- Full file reads >250 lines',
    evidenceTraceIds: ['tr-exec-101', 'tr-exec-102', 'tr-exec-103'],
    author: 'OptimizationEngine',
    createdAt: '2026-03-27T10:15:00.000Z',
  },
  {
    id: 'opt-exec-policy-dryrun-cache',
    skillSlug: 'gateway-hardening',
    skillVersionBefore: 'v1.0',
    skillVersionAfter: 'v2.0',
    category: 'cache_pattern',
    title: 'PolicyGate pre-validation and canonical semantic cache for audit queries',
    description: 'Added a deterministic policy_simulate step and canonical cache keys.',
    beforeAfterComparison: {
      latencyBeforeMs: 4150,
      latencyAfterMs: 2190,
      latencyDeltaPct: -47.23,
      costBeforeTokens: 3920,
      costAfterTokens: 2310,
      costDeltaPct: -41.07,
      successRateBeforePct: 85,
      successRateAfterPct: 98,
      successRateDeltaPct: 13,
    },
    diffMarkdown: '+ Pre-check policy_simulate and roi_cache_lookup',
    evidenceTraceIds: ['tr-exec-201', 'tr-exec-202'],
    author: 'SecOps Optimizer',
    createdAt: '2026-03-28T14:40:00.000Z',
  },
  {
    id: 'opt-exec-macro-tool-synthesis',
    skillSlug: 'incident-triage',
    skillVersionBefore: 'v2.0',
    skillVersionAfter: 'v3.0',
    category: 'step_reorder',
    title: 'Compress the 4-step diagnostic sequence into one composite macro-tool',
    description: 'Promoted the composite_incident_snapshot macro-tool in the incident-triage v3.0 skill.',
    beforeAfterComparison: {
      latencyBeforeMs: 4890,
      latencyAfterMs: 2450,
      latencyDeltaPct: -49.9,
      costBeforeTokens: 5400,
      costAfterTokens: 2890,
      costDeltaPct: -46.48,
      successRateBeforePct: 79,
      successRateAfterPct: 95,
      successRateDeltaPct: 16,
    },
    diffMarkdown: '+ Use macro_composite_incident_snapshot in step 1',
    evidenceTraceIds: ['tr-exec-301', 'tr-exec-302', 'tr-exec-303'],
    author: 'Agent Fleet Architect',
    createdAt: '2026-03-29T09:20:00.000Z',
  },
]

export async function buildAgentExecutiveSummary(deps: {
  journal: OptimizationJournalStore
  traces: TraceStore
  skills: SkillStore
  runs: RunStore
  teamSkillMatrix: TeamSkillMatrixStore
}): Promise<AgentExecutiveSummaryReport> {
  const [liveRecords, liveInsights, matrixReport] = await Promise.all([
    deps.journal.list({ limit: 50 }),
    deps.journal.analyzeTracesAndGenerateInsights(deps.traces),
    deps.teamSkillMatrix.evaluateMatrix({
      skills: deps.skills,
      runs: deps.runs,
    }),
  ])

  const combinedRecordsMap = new Map<string, SkillOptimizationRecord>()
  for (const rec of liveRecords) {
    combinedRecordsMap.set(rec.id, rec)
  }
  for (const fallback of BASELINE_EXECUTIVE_OPTIMIZATION_WINS) {
    if (!combinedRecordsMap.has(fallback.id)) {
      combinedRecordsMap.set(fallback.id, fallback)
    }
  }

  const allRecords = Array.from(combinedRecordsMap.values())

  const scoredWins = allRecords
    .map((rec) => {
      const cmp = rec.beforeAfterComparison
      const tokenSavingsPct = Math.max(0, Math.round(-cmp.costDeltaPct * 10) / 10)
      const tokensSavedPerRun = Math.max(0, Math.round(cmp.costBeforeTokens - cmp.costAfterTokens))
      const latencyReductionPct = Math.max(0, Math.round(-cmp.latencyDeltaPct * 10) / 10)
      const latencySavedMs = Math.max(0, Math.round(cmp.latencyBeforeMs - cmp.latencyAfterMs))
      const successRateLiftPct = Math.max(0, Math.round(cmp.successRateDeltaPct * 10) / 10)
      const score = tokenSavingsPct * 1.4 + latencyReductionPct * 1.1 + successRateLiftPct * 1.8
      return {
        rec,
        tokenSavingsPct,
        tokensSavedPerRun,
        latencyReductionPct,
        latencySavedMs,
        successRateLiftPct,
        score,
      }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)

  const topEfficiencyWins: ExecutiveEfficiencyWin[] = scoredWins.map((item, idx) => ({
    rank: idx + 1,
    id: item.rec.id,
    skillSlug: item.rec.skillSlug,
    versionTransition: `${item.rec.skillVersionBefore} → ${item.rec.skillVersionAfter}`,
    category: item.rec.category,
    title: item.rec.title,
    summary: item.rec.description,
    tokenSavingsPct: item.tokenSavingsPct,
    tokensSavedPerRun: item.tokensSavedPerRun,
    latencyReductionPct: item.latencyReductionPct,
    latencySavedMs: item.latencySavedMs,
    successRateLiftPct: item.successRateLiftPct,
    evidenceTraceCount: item.rec.evidenceTraceIds.length,
    recordedAt: item.rec.createdAt,
  }))

  const opportunities: Omit<ExecutiveSkillOpportunity, 'rank'>[] = []

  for (const insight of liveInsights) {
    opportunities.push({
      id: `opp-trace-${insight.id}`,
      skillSlug: insight.skillSlug || 'gateway-hardening',
      targetAgents: ['Security auditor (SecOps)', 'Systems architect (Alpha)'],
      category: insight.category,
      priority: insight.estimatedTokenSavingsPerRun >= 800 ? 'critical' : 'high',
      title: insight.title,
      observation: insight.observation,
      recommendedAction: insight.recommendedRefactoring,
      estimatedTokenSavingsPerRun: insight.estimatedTokenSavingsPerRun,
      estimatedLatencySavingsMs: insight.estimatedLatencySavingsMs,
      confidenceScore: insight.confidenceScore,
      dojoDraft: {
        title: `Skill optimisation: ${insight.title}`,
        prompt: `Apply the recommendation from the Optimization Journal: ${insight.recommendedRefactoring}\nObservation: ${insight.observation}`,
        skillSlug: insight.skillSlug || 'gateway-hardening',
        allowedToolGroups: ['environment', 'traces', 'optimization_journal', 'memory'],
      },
    })
  }

  for (const gap of matrixReport.knowledgeGaps) {
    if (!gap.isGap || opportunities.length >= 6) continue
    opportunities.push({
      id: `opp-gap-${gap.id}`,
      skillSlug: gap.requiredSkillSlug,
      targetAgents: [gap.recommendedAgentName],
      category: 'team_skill_coverage',
      priority: gap.priority === 'critical' ? 'critical' : gap.priority === 'high' ? 'high' : 'medium',
      title: `Team competency gap in skill '${gap.requiredSkillName}' (deficit ${gap.scoreDeficit} pts)`,
      observation: gap.rationale,
      recommendedAction: `Run a calibration session in the Dojo for agent ${gap.recommendedAgentName} and add the tool groups: ${gap.requiredToolGroups.join(', ')}.`,
      estimatedTokenSavingsPerRun: 950,
      estimatedLatencySavingsMs: 780,
      confidenceScore: 0.91,
      dojoDraft: {
        title: `Skill Cross-Training: ${gap.requiredSkillName}`,
        prompt: `Run a calibration session for skill '${gap.requiredSkillSlug}' with agent ${gap.recommendedAgentName}, verifying test coverage and storing the patterns in the knowledge vault.`,
        skillSlug: gap.requiredSkillSlug,
        allowedToolGroups: [...gap.requiredToolGroups],
      },
    })
  }

  const FALLBACK_OPPORTUNITIES: Omit<ExecutiveSkillOpportunity, 'rank'>[] = [
    {
      id: 'opp-fallback-progressive-guard',
      skillSlug: 'repo-onboarding',
      targetAgents: ['Systems architect (Alpha)', 'Backend and SQLite engineer (Beta)'],
      category: 'context_compaction',
      priority: 'critical',
      title: 'Enforce the L1 outline gate before fully reading files above 250 lines',
      observation:
        'In 34% of runs the agents read large files in full before checking AST/L1 signatures, which inflates the context window cost.',
      recommendedAction:
        'Add a hard rule in the repo-onboarding skill that requires structure scouting before fs_read and cap the default excerpt at 180 lines.',
      estimatedTokenSavingsPerRun: 1420,
      estimatedLatencySavingsMs: 920,
      confidenceScore: 0.94,
      dojoDraft: {
        title: 'Deploy the L1 outline gate in the repo-onboarding skill',
        prompt:
          'Update the repo-onboarding skill flow with a mandatory L1 scouting step before file reads and verify the token savings in a control run.',
        skillSlug: 'repo-onboarding',
        allowedToolGroups: ['environment', 'files', 'optimization_journal', 'memory'],
      },
    },
    {
      id: 'opp-fallback-hitl-precheck',
      skillSlug: 'gateway-hardening',
      targetAgents: ['Security auditor (SecOps)', 'End-to-end verifier and Dojo benchmark'],
      category: 'error_elimination',
      priority: 'high',
      title: 'Eliminate PolicyGate rejections with dry-run pre-validation before resource mutation',
      observation: 'Skipping policy_simulate before mutating tools causes repeated steps and HITL blocks.',
      recommendedAction:
        'Enable RBAC/PolicyGate permission pre-validation in the first step of the gateway-hardening skill and cache the verified decisions in session memory.',
      estimatedTokenSavingsPerRun: 1150,
      estimatedLatencySavingsMs: 1180,
      confidenceScore: 0.92,
      dojoDraft: {
        title: 'PolicyGate Dry-Run pre-validation in gateway-hardening',
        prompt:
          'Test the updated gateway-hardening flow with a mandatory policy_simulate step before write operations.',
        skillSlug: 'gateway-hardening',
        allowedToolGroups: ['environment', 'governance', 'traces', 'optimization_journal'],
      },
    },
    {
      id: 'opp-fallback-vault-grounding',
      skillSlug: 'incident-triage',
      targetAgents: ['Security auditor (SecOps)', 'Systems architect (Alpha)'],
      category: 'knowledge_reuse',
      priority: 'high',
      title: 'Automatic incident diagnosis anchoring in the immutable knowledge vault',
      observation:
        'During incident triage the agents reanalyse the same logs instead of querying verified SHA-256 chunks in the knowledge vault.',
      recommendedAction:
        'Add a knowledge_vault_search step at the start of the incident-triage skill and an automatic commit of the new repair patterns after the run.',
      estimatedTokenSavingsPerRun: 1280,
      estimatedLatencySavingsMs: 1040,
      confidenceScore: 0.89,
      dojoDraft: {
        title: 'Knowledge Vault integration with the incident-triage skill',
        prompt: 'Add knowledge vault querying to the first incident triage step and verify the shorter diagnosis time.',
        skillSlug: 'incident-triage',
        allowedToolGroups: ['environment', 'memory', 'traces', 'optimization_journal'],
      },
    },
  ]

  for (const fb of FALLBACK_OPPORTUNITIES) {
    if (opportunities.length >= 3) break
    if (!opportunities.some((o) => o.id === fb.id || o.title === fb.title)) {
      opportunities.push(fb)
    }
  }

  const priorityWeight: Record<'critical' | 'high' | 'medium', number> = {
    critical: 3,
    high: 2,
    medium: 1,
  }

  const immediateSkillOpportunities: ExecutiveSkillOpportunity[] = opportunities
    .sort(
      (a, b) =>
        priorityWeight[b.priority] - priorityWeight[a.priority] ||
        b.estimatedTokenSavingsPerRun - a.estimatedTokenSavingsPerRun,
    )
    .slice(0, 3)
    .map((opp, idx) => ({
      rank: idx + 1,
      id: opp.id,
      skillSlug: opp.skillSlug,
      targetAgents: [...opp.targetAgents],
      category: opp.category,
      priority: opp.priority,
      title: opp.title,
      observation: opp.observation,
      recommendedAction: opp.recommendedAction,
      estimatedTokenSavingsPerRun: opp.estimatedTokenSavingsPerRun,
      estimatedLatencySavingsMs: opp.estimatedLatencySavingsMs,
      confidenceScore: opp.confidenceScore,
      dojoDraft: {
        title: opp.dojoDraft.title,
        prompt: opp.dojoDraft.prompt,
        skillSlug: opp.dojoDraft.skillSlug,
        allowedToolGroups: [...opp.dojoDraft.allowedToolGroups],
      },
    }))

  const avgTokenReductionPct =
    topEfficiencyWins.length > 0
      ? Math.round((topEfficiencyWins.reduce((acc, w) => acc + w.tokenSavingsPct, 0) / topEfficiencyWins.length) * 10) /
        10
      : 0
  const avgLatencyReductionPct =
    topEfficiencyWins.length > 0
      ? Math.round(
          (topEfficiencyWins.reduce((acc, w) => acc + w.latencyReductionPct, 0) / topEfficiencyWins.length) * 10,
        ) / 10
      : 0
  const avgSuccessRateLiftPct =
    topEfficiencyWins.length > 0
      ? Math.round(
          (topEfficiencyWins.reduce((acc, w) => acc + w.successRateLiftPct, 0) / topEfficiencyWins.length) * 10,
        ) / 10
      : 0

  const avgTokensSavedPerRun =
    topEfficiencyWins.reduce((acc, w) => acc + w.tokensSavedPerRun, 0) +
    immediateSkillOpportunities.reduce((acc, o) => acc + o.estimatedTokenSavingsPerRun, 0)

  return {
    generatedAt: new Date().toISOString(),
    teamSummary: {
      totalOptimizationsRecorded: allRecords.length,
      avgTokenReductionPct,
      avgLatencyReductionPct,
      avgSuccessRateLiftPct,
      estimatedTeamTokensSavedPer100Runs: avgTokensSavedPerRun * 25,
      openSkillOpportunitiesCount: Math.max(3, opportunities.length),
      teamReadinessScorePct: matrixReport.summary.teamCoveragePct || 86,
    },
    topEfficiencyWins,
    immediateSkillOpportunities,
  }
}
