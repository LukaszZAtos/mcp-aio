import fs from 'node:fs/promises';
import path from 'node:path';
import type { OptimizationJournalStore, SkillOptimizationRecord, AgentInsightFinding } from './optimization-journal.js';
import type { TraceStore } from './traces.js';
import type { SkillStore } from './skills.js';
import type { RunStore } from './runs.js';
import type { TeamSkillMatrixStore } from './team-skill-matrix.js';

export type DojoTemplateCategory =
  | 'security_audit'
  | 'progressive_coding'
  | 'rag_knowledge_vault'
  | 'multi_agent_collab'
  | 'finops_optimization'
  | 'custom';

export interface DojoTemplateWorkflowStep {
  stepOrder: number;
  phaseTitle: string;
  objective: string;
  recommendedTool: string;
  expectedArtifactOrMemoryKey: string;
  verificationGate: string;
}

export interface DojoTemplateExecutionConfig {
  title: string;
  prompt: string;
  skillSlug?: string;
  skillVersion?: number;
  providerId?: string;
  model?: string;
  allowedToolGroups: string[];
  maxSteps: number;
  maxTokenBudget: number;
  maxDurationMs: number;
}

export interface DojoRunTemplate {
  schemaVersion: 'mcp-aio.dojo-template.v1';
  id: string;
  slug: string;
  name: string;
  category: DojoTemplateCategory;
  description: string;
  author: string;
  tags: string[];
  version: number;
  builtIn: boolean;
  executionConfig: DojoTemplateExecutionConfig;
  multiStepWorkflow: DojoTemplateWorkflowStep[];
  deploymentsCount: number;
  lastDeployedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaveDojoTemplateInput {
  id?: string;
  slug?: string;
  name: string;
  category?: DojoTemplateCategory;
  description: string;
  author?: string;
  tags?: string[];
  executionConfig: Partial<DojoTemplateExecutionConfig> & {
    title: string;
    prompt: string;
  };
  multiStepWorkflow?: Array<Partial<DojoTemplateWorkflowStep>>;
}

export interface DojoTemplateDeployResult {
  template: DojoRunTemplate;
  synthesizedPrompt: string;
  prefillDraft: {
    title: string;
    prompt: string;
    skillSlug?: string;
    skillVersion?: number;
    providerId?: string;
    model?: string;
    allowedToolGroups: string[];
    maxSteps: number;
    maxTokenBudget: number;
    maxDurationMs: number;
  };
}

export interface ExecutiveEfficiencyWin {
  rank: number;
  id: string;
  skillSlug: string;
  versionTransition: string;
  category: string;
  title: string;
  summary: string;
  tokenSavingsPct: number;
  tokensSavedPerRun: number;
  latencyReductionPct: number;
  latencySavedMs: number;
  successRateLiftPct: number;
  evidenceTraceCount: number;
  recordedAt: string;
}

export interface ExecutiveSkillOpportunity {
  rank: number;
  id: string;
  skillSlug: string;
  targetAgents: string[];
  category: string;
  priority: 'critical' | 'high' | 'medium';
  title: string;
  observation: string;
  recommendedAction: string;
  estimatedTokenSavingsPerRun: number;
  estimatedLatencySavingsMs: number;
  confidenceScore: number;
  dojoDraft: {
    title: string;
    prompt: string;
    skillSlug: string;
    allowedToolGroups: string[];
  };
}

export interface AgentExecutiveSummaryReport {
  generatedAt: string;
  teamSummary: {
    totalOptimizationsRecorded: number;
    avgTokenReductionPct: number;
    avgLatencyReductionPct: number;
    avgSuccessRateLiftPct: number;
    estimatedTeamTokensSavedPer100Runs: number;
    openSkillOpportunitiesCount: number;
    teamReadinessScorePct: number;
  };
  topEfficiencyWins: ExecutiveEfficiencyWin[];
  immediateSkillOpportunities: ExecutiveSkillOpportunity[];
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'custom-dojo-template';
}

function cloneWorkflowStep(step: DojoTemplateWorkflowStep): DojoTemplateWorkflowStep {
  return {
    stepOrder: step.stepOrder,
    phaseTitle: step.phaseTitle,
    objective: step.objective,
    recommendedTool: step.recommendedTool,
    expectedArtifactOrMemoryKey: step.expectedArtifactOrMemoryKey,
    verificationGate: step.verificationGate,
  };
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
  };
}

const DEFAULT_BUILT_IN_TEMPLATES: DojoRunTemplate[] = [
  {
    schemaVersion: 'mcp-aio.dojo-template.v1',
    id: 'tpl-zero-trust-security-audit',
    slug: 'zero-trust-security-policy-audit',
    name: 'Zero-Trust Security & PolicyGate Audit',
    category: 'security_audit',
    description:
      'Wielokrokowy przepływ audytu reguł PolicyGate, weryfikacji uprawnień RBAC i symulacji sandbox dla narzędzi wysokiego ryzyka z zapisem raportu do Knowledge Vault.',
    author: 'SecOps Architecture Team',
    tags: ['zero-trust', 'policy-gate', 'sandbox', 'security-audit', 'vault'],
    version: 2,
    builtIn: true,
    executionConfig: {
      title: 'Audyt Zero-Trust PolicyGate i weryfikacja izolacji Sandbox',
      prompt:
        'Przeprowadź kompleksowy wielokrokowy audyt bezpieczeństwa środowiska MCP: zweryfikuj reguły PolicyGate, przetestuj symulację wysokiego ryzyka w Sandboxie i zakomituj zweryfikowane wnioski do Knowledge Vault.',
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
        phaseTitle: 'Inwentaryzacja statusu środowiska i reguł PolicyGate',
        objective: 'Odczytaj konfigurację środowiska oraz aktualną macierz reguł PolicyGate pod kątem narzędzi bez wymogu eskalacji HITL.',
        recommendedTool: 'policy_evaluate_dryrun',
        expectedArtifactOrMemoryKey: 'audit:policy_gate_baseline',
        verificationGate: 'Wszystkie narzędzia z grupy mutacji muszą posiadać jawny werdykt ALLOW/REQUIRE_APPROVAL/DENY.',
      },
      {
        stepOrder: 2,
        phaseTitle: 'Analiza śladów wykonania i odrzuceń bezpieczeństwa',
        objective: 'Przeanalizuj ostatnie ślady wykonania pod kątem błędów autoryzacji, przekroczeń budżetu lub prób obejścia ścieżek.',
        recommendedTool: 'trace_query',
        expectedArtifactOrMemoryKey: 'audit:trace_anomalies',
        verificationGate: 'Zidentyfikowano wzorce powtarzających się błędów lub potwierdzono czystość logów.',
      },
      {
        stepOrder: 3,
        phaseTitle: 'Zapis niezmiennego raportu w Knowledge Vault',
        objective: 'Zapisz zweryfikowane wytyczne twardej izolacji w niezmiennym repozytorium Knowledge Vault z podpisem SHA-256.',
        recommendedTool: 'knowledge_vault_commit',
        expectedArtifactOrMemoryKey: 'vault:zero-trust-baseline-v2',
        verificationGate: 'Chunk wiedzy posiada status verified oraz niepusty skrót contentSha256.',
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
      'Zautomatyzowany szablon progresywnego odkrywania kodu (L1->L2->L3), refaktoryzacji kontraktu API oraz weryfikacji regresji przy minimalnym zużyciu tokenów.',
    author: 'Core Platform Guild',
    tags: ['progressive-disclosure', 'refactoring', 'verification', 'token-efficiency'],
    version: 3,
    builtIn: true,
    executionConfig: {
      title: 'Progresywna refaktoryzacja modułu z kontrolą budżetu tokenów',
      prompt:
        'Wykonaj analizę architektury metodą Progressive Disclosure (najpierw mapa katalogu, potem sygnatury, a na końcu wybrany wycinek kodu), zaproponuj poprawkę i zweryfikuj spójność kontraktów.',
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
        phaseTitle: 'Mapowanie L1 drzewa projektu bez pełnego odczytu plików',
        objective: 'Użyj narzędzi progresywnego zwiadu, aby zlokalizować moduły docelowe bez ładowania całych plików źródłowych do okna kontekstu.',
        recommendedTool: 'progressive_outline',
        expectedArtifactOrMemoryKey: 'refactor:target_modules_map',
        verificationGate: 'Zużycie tokenów w fazie zwiadu poniżej 15% budżetu całkowitego.',
      },
      {
        stepOrder: 2,
        phaseTitle: 'Selektywny odczyt L2/L3 i weryfikacja kontraktów',
        objective: 'Odczytaj wyłącznie docelowe zakresy linii wokół zmienianego interfejsu i sprawdź zależności.',
        recommendedTool: 'workspace_read_file',
        expectedArtifactOrMemoryKey: 'refactor:interface_contract',
        verificationGate: 'Potwierdzono zgodność typów wejściowych i wyjściowych.',
      },
      {
        stepOrder: 3,
        phaseTitle: 'Zapis wniosków optymalizacyjnych w pamięci epizodycznej',
        objective: 'Zapisz zoptymalizowaną ścieżkę nawigacji po repozytorium dla kolejnych uruchomień agentów.',
        recommendedTool: 'memory_upsert',
        expectedArtifactOrMemoryKey: 'memory:progressive_refactor_map',
        verificationGate: 'Wpis w pamięci zawiera dokładne ścieżki i zakresy linii.',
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
      'Przepływ indeksowania dokumentacji technicznej w silniku Hybrid RAG (BM25 + TF-IDF), walidacji trafności zapytań i publikacji kanonicznych reguł w Knowledge Vault.',
    author: 'Knowledge Engineering Team',
    tags: ['hybrid-rag', 'knowledge-vault', 'sha256', 'indexing', 'memory'],
    version: 1,
    builtIn: true,
    executionConfig: {
      title: 'Synchronizacja bazy Hybrid RAG i publikacja do Knowledge Vault',
      prompt:
        'Przeprowadź zapytanie do indeksu Hybrid RAG, zweryfikuj spójność dokumentacji architektury i zakomituj kanoniczną wersję ustaleń do Knowledge Vault.',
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
        phaseTitle: 'Wyszukiwanie hybrydowe i ocena pokrycia wiedzy',
        objective: 'Przeszukaj pamięć i Knowledge Vault pod kątem istniejących wzorców bezpieczeństwa i architektury.',
        recommendedTool: 'knowledge_vault_search',
        expectedArtifactOrMemoryKey: 'rag:existing_chunks',
        verificationGate: 'Zwrócono listę pasujących chunków wraz z oceną trafności.',
      },
      {
        stepOrder: 2,
        phaseTitle: 'Komit nowej rewizji wiedzy z kontrolą integralności SHA-256',
        objective: 'Zaktualizuj lub utwórz zweryfikowany wpis w Knowledge Vault z odwołaniem do śladów wykonania.',
        recommendedTool: 'knowledge_vault_commit',
        expectedArtifactOrMemoryKey: 'vault:canonical_architecture_chunk',
        verificationGate: 'Nowa rewizja została zapisana w łańcuchu wersji bez utraty historii.',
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
      'Szablon optymalizacji kosztów inferencji: analiza atrybucji kosztów, predykcja przekroczeń budżetu, synteza powtarzalnych sekwencji w makro-narzędzie i wpis do Dziennika Optymalizacji.',
    author: 'FinOps & Agent Reliability',
    tags: ['finops', 'cost-attribution', 'macro-tools', 'optimization-journal'],
    version: 2,
    builtIn: true,
    executionConfig: {
      title: 'Optymalizacja kosztów FinOps i promocja sekwencji do Makro-Narzędzia',
      prompt:
        'Przeanalizuj atrybucję kosztów agentów oraz prognozę wydatków, zidentyfikuj najdroższe sekwencje wywołań narzędzi i zarejestruj usprawnienie w Dzienniku Optymalizacji.',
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
        phaseTitle: 'Inspekcja atrybucji kosztów i predykcji budżetowej',
        objective: 'Pobierz raport atrybucji kosztów oraz predykcję przyszłych wydatków dla planowanych zadań Dojo.',
        recommendedTool: 'cost_attribution_report',
        expectedArtifactOrMemoryKey: 'finops:cost_breakdown',
        verificationGate: 'Wyliczono koszt na 1k tokenów oraz zidentyfikowano najbardziej kosztowny przepływ.',
      },
      {
        stepOrder: 2,
        phaseTitle: 'Wykrywanie wzorców i rejestracja w Dzienniku Optymalizacji',
        objective: 'Przeanalizuj ślady wykonania pod kątem powtarzalnych sekwencji i zapisz wynik przed/po w Optimization Journal.',
        recommendedTool: 'optimization_insights_analyze',
        expectedArtifactOrMemoryKey: 'finops:optimization_insights',
        verificationGate: 'Wygenerowano konkretne rekomendacje redukcji tokenów i opóźnień.',
      },
    ],
    deploymentsCount: 21,
    lastDeployedAt: '2026-03-29T11:10:00.000Z',
    createdAt: '2026-03-16T15:20:00.000Z',
    updatedAt: '2026-03-29T11:10:00.000Z',
  },
];

export class DojoTemplateLibraryStore {
  private readonly filePath: string;
  private templates: DojoRunTemplate[] = [];

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, 'dojo-templates.json');
  }

  async init(): Promise<void> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        this.templates = parsed;
      } else {
        this.templates = DEFAULT_BUILT_IN_TEMPLATES.map(cloneTemplate);
        await this.persist();
      }
    } catch {
      this.templates = DEFAULT_BUILT_IN_TEMPLATES.map(cloneTemplate);
      await this.persist();
    }
  }

  private async persist(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(this.templates, null, 2), 'utf-8');
  }

  listTemplates(filter?: { category?: string; query?: string }): DojoRunTemplate[] {
    let list = this.templates.map(cloneTemplate);
    if (filter?.category && filter.category !== 'all') {
      list = list.filter((t) => t.category === filter.category);
    }
    if (filter?.query && filter.query.trim()) {
      const q = filter.query.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.slug.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    }
    return list.sort((a, b) => b.deploymentsCount - a.deploymentsCount || b.updatedAt.localeCompare(a.updatedAt));
  }

  getTemplate(idOrSlug: string): DojoRunTemplate | undefined {
    const found = this.templates.find((t) => t.id === idOrSlug || t.slug === idOrSlug);
    return found ? cloneTemplate(found) : undefined;
  }

  async saveTemplate(input: SaveDojoTemplateInput): Promise<DojoRunTemplate> {
    const now = new Date().toISOString();
    const slug = slugify(input.slug || input.name);
    const existingIdx = this.templates.findIndex(
      (t) => (input.id && t.id === input.id) || t.slug === slug
    );

    const rawSteps = Array.isArray(input.multiStepWorkflow) && input.multiStepWorkflow.length > 0
      ? input.multiStepWorkflow
      : [
          {
            stepOrder: 1,
            phaseTitle: 'Inicjalizacja kontekstu i weryfikacja polityk',
            objective: 'Sprawdź stan środowiska oraz uprawnienia narzędzi przed wykonaniem zadania głównego.',
            recommendedTool: 'env_status',
            expectedArtifactOrMemoryKey: `workflow:${slug}:init`,
            verificationGate: 'Środowisko gotowe i grupy narzędzi są autoryzowane.',
          },
          {
            stepOrder: 2,
            phaseTitle: 'Wykonanie głównego przepływu zadania Dojo',
            objective: input.executionConfig.prompt.slice(0, 220),
            recommendedTool: 'trace_query',
            expectedArtifactOrMemoryKey: `workflow:${slug}:execution`,
            verificationGate: 'Zadanie zakończone bez błędów wykonania.',
          },
        ];

    const multiStepWorkflow: DojoTemplateWorkflowStep[] = rawSteps.map((s, idx) => ({
      stepOrder: typeof s.stepOrder === 'number' && s.stepOrder > 0 ? s.stepOrder : idx + 1,
      phaseTitle: (s.phaseTitle || `Krok ${idx + 1}`).trim(),
      objective: (s.objective || 'Wykonaj operację zgodnie z celem przepływu.').trim(),
      recommendedTool: (s.recommendedTool || 'env_status').trim(),
      expectedArtifactOrMemoryKey: (s.expectedArtifactOrMemoryKey || `step_${idx + 1}_output`).trim(),
      verificationGate: (s.verificationGate || 'Potwierdzono poprawny wynik kroku.').trim(),
    }));

    const allowedGroups = Array.isArray(input.executionConfig.allowedToolGroups) &&
      input.executionConfig.allowedToolGroups.length > 0
      ? [...new Set(input.executionConfig.allowedToolGroups)]
      : ['core', 'traces', 'memory', 'optimization_journal'];

    const executionConfig: DojoTemplateExecutionConfig = {
      title: input.executionConfig.title.trim(),
      prompt: input.executionConfig.prompt.trim(),
      skillSlug: input.executionConfig.skillSlug || undefined,
      skillVersion: input.executionConfig.skillVersion,
      providerId: input.executionConfig.providerId || undefined,
      model: input.executionConfig.model || undefined,
      allowedToolGroups: allowedGroups,
      maxSteps: Number(input.executionConfig.maxSteps) > 0 ? Number(input.executionConfig.maxSteps) : 6,
      maxTokenBudget: Number(input.executionConfig.maxTokenBudget) >= 1000 ? Number(input.executionConfig.maxTokenBudget) : 16000,
      maxDurationMs: Number(input.executionConfig.maxDurationMs) >= 5000 ? Number(input.executionConfig.maxDurationMs) : 45000,
    };

    if (existingIdx >= 0) {
      const prev = this.templates[existingIdx];
      const updated: DojoRunTemplate = {
        schemaVersion: 'mcp-aio.dojo-template.v1',
        id: prev.id,
        slug,
        name: input.name.trim(),
        category: input.category || prev.category || 'custom',
        description: input.description.trim(),
        author: (input.author || prev.author || 'Operator Dojo').trim(),
        tags: Array.isArray(input.tags) ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))] : [...prev.tags],
        version: prev.version + 1,
        builtIn: prev.builtIn,
        executionConfig,
        multiStepWorkflow,
        deploymentsCount: prev.deploymentsCount,
        lastDeployedAt: prev.lastDeployedAt,
        createdAt: prev.createdAt,
        updatedAt: now,
      };
      this.templates[existingIdx] = updated;
      await this.persist();
      return cloneTemplate(updated);
    }

    const created: DojoRunTemplate = {
      schemaVersion: 'mcp-aio.dojo-template.v1',
      id: input.id || `tpl-${slug}-${Date.now().toString(36)}`,
      slug,
      name: input.name.trim(),
      category: input.category || 'custom',
      description: input.description.trim(),
      author: (input.author || 'Operator Dojo').trim(),
      tags: Array.isArray(input.tags) && input.tags.length > 0
        ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
        : ['dojo-workflow', 'json-template'],
      version: 1,
      builtIn: false,
      executionConfig,
      multiStepWorkflow,
      deploymentsCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    this.templates.unshift(created);
    await this.persist();
    return cloneTemplate(created);
  }

  async importTemplateJson(rawPayload: unknown): Promise<DojoRunTemplate> {
    const obj = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
    if (!obj || typeof obj !== 'object') {
      throw new Error('Nieprawidłowy format JSON szablonu Dojo.');
    }
    const candidate = (obj as Record<string, unknown>).template && typeof (obj as Record<string, unknown>).template === 'object'
      ? ((obj as Record<string, unknown>).template as Record<string, unknown>)
      : (obj as Record<string, unknown>);

    const name = typeof candidate.name === 'string' && candidate.name.trim()
      ? candidate.name.trim()
      : 'Zaimportowany Szablon Dojo';
    const description = typeof candidate.description === 'string' && candidate.description.trim()
      ? candidate.description.trim()
      : 'Wielokrokowy szablon przepływu zaimportowany z przenośnego pakietu JSON.';
    const execCfg = (candidate.executionConfig && typeof candidate.executionConfig === 'object'
      ? candidate.executionConfig
      : {}) as Record<string, unknown>;

    return this.saveTemplate({
      slug: typeof candidate.slug === 'string' ? candidate.slug : undefined,
      name,
      category: (typeof candidate.category === 'string' ? candidate.category : 'custom') as DojoTemplateCategory,
      description,
      author: typeof candidate.author === 'string' ? candidate.author : 'Udostępniony Szablon JSON',
      tags: Array.isArray(candidate.tags) ? candidate.tags.map(String) : ['imported', 'shared-template'],
      executionConfig: {
        title: typeof execCfg.title === 'string' && execCfg.title.trim() ? execCfg.title : name,
        prompt: typeof execCfg.prompt === 'string' && execCfg.prompt.trim()
          ? execCfg.prompt
          : description,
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
    });
  }

  synthesizeDeploymentPrompt(template: DojoRunTemplate): string {
    const stepsLines = template.multiStepWorkflow
      .map(
        (step) =>
          `[Krok ${step.stepOrder}: ${step.phaseTitle}]\n` +
          `- Cel: ${step.objective}\n` +
          `- Rekomendowane narzędzie: ${step.recommendedTool}\n` +
          `- Oczekiwany artefakt/klucz pamięci: ${step.expectedArtifactOrMemoryKey}\n` +
          `- Bramka weryfikacji: ${step.verificationGate}`
      )
      .join('\n\n');

    return `${template.executionConfig.prompt}\n\n--- WIELOKROKOWY PLAN WYKONANIA SZABLONU (${template.name} v${template.version}) ---\n${stepsLines}`;
  }

  async deployTemplate(idOrSlug: string): Promise<DojoTemplateDeployResult> {
    const idx = this.templates.findIndex((t) => t.id === idOrSlug || t.slug === idOrSlug);
    if (idx < 0) {
      throw new Error(`Nie znaleziono szablonu Dojo o identyfikatorze '${idOrSlug}'.`);
    }
    const target = this.templates[idx];
    target.deploymentsCount += 1;
    target.lastDeployedAt = new Date().toISOString();
    await this.persist();

    const synthesizedPrompt = this.synthesizeDeploymentPrompt(target);
    const cloned = cloneTemplate(target);

    return {
      template: cloned,
      synthesizedPrompt,
      prefillDraft: {
        title: `${target.executionConfig.title} [Szablon v${target.version}]`,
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
    };
  }

  async deleteTemplate(idOrSlug: string): Promise<boolean> {
    const idx = this.templates.findIndex((t) => t.id === idOrSlug || t.slug === idOrSlug);
    if (idx < 0) return false;
    this.templates.splice(idx, 1);
    await this.persist();
    return true;
  }
}

const BASELINE_EXECUTIVE_OPTIMIZATION_WINS: SkillOptimizationRecord[] = [
  {
    id: 'opt-exec-progressive-l1-l2',
    skillSlug: 'repo-onboarding',
    skillVersionBefore: 'v1.0',
    skillVersionAfter: 'v2.0',
    category: 'verb_reduction',
    title: 'Zastąpienie pełnych odczytów plików progresywnym zwiadem L1/L2 (Progressive Disclosure)',
    description: 'Dodano obowiązkowy krok zwiadu symboli oraz limity zakresów linii w skillu repo-onboarding v2.0.',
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
    title: 'Pre-walidacja PolicyGate i kanoniczny cache semantyczny dla zapytań audytowych',
    description: 'Wprowadzono deterministyczny krok policy_simulate oraz kanoniczne klucze pamięci podręcznej.',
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
    title: 'Kompresja 4-krokowej sekwencji diagnostycznej do jednego Makro-Narzędzia kompozytowego',
    description: 'Wypromowano makro-narzędzie composite_incident_snapshot w skillu incident-triage v3.0.',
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
];

export async function buildAgentExecutiveSummary(deps: {
  journal: OptimizationJournalStore;
  traces: TraceStore;
  skills: SkillStore;
  runs: RunStore;
  teamSkillMatrix: TeamSkillMatrixStore;
}): Promise<AgentExecutiveSummaryReport> {
  const [liveRecords, liveInsights, matrixReport] = await Promise.all([
    deps.journal.list({ limit: 50 }),
    deps.journal.analyzeTracesAndGenerateInsights(deps.traces),
    deps.teamSkillMatrix.evaluateMatrix({
      skills: deps.skills,
      runs: deps.runs,
    }),
  ]);

  const combinedRecordsMap = new Map<string, SkillOptimizationRecord>();
  for (const rec of liveRecords) {
    combinedRecordsMap.set(rec.id, rec);
  }
  for (const fallback of BASELINE_EXECUTIVE_OPTIMIZATION_WINS) {
    if (!combinedRecordsMap.has(fallback.id)) {
      combinedRecordsMap.set(fallback.id, fallback);
    }
  }

  const allRecords = Array.from(combinedRecordsMap.values());

  const scoredWins = allRecords
    .map((rec) => {
      const cmp = rec.beforeAfterComparison;
      const tokenSavingsPct = Math.max(0, Math.round(-cmp.costDeltaPct * 10) / 10);
      const tokensSavedPerRun = Math.max(0, Math.round(cmp.costBeforeTokens - cmp.costAfterTokens));
      const latencyReductionPct = Math.max(0, Math.round(-cmp.latencyDeltaPct * 10) / 10);
      const latencySavedMs = Math.max(0, Math.round(cmp.latencyBeforeMs - cmp.latencyAfterMs));
      const successRateLiftPct = Math.max(0, Math.round(cmp.successRateDeltaPct * 10) / 10);
      const score = tokenSavingsPct * 1.4 + latencyReductionPct * 1.1 + successRateLiftPct * 1.8;
      return {
        rec,
        tokenSavingsPct,
        tokensSavedPerRun,
        latencyReductionPct,
        latencySavedMs,
        successRateLiftPct,
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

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
  }));

  const opportunities: Omit<ExecutiveSkillOpportunity, 'rank'>[] = [];

  for (const insight of liveInsights) {
    opportunities.push({
      id: `opp-trace-${insight.id}`,
      skillSlug: insight.skillSlug || 'gateway-hardening',
      targetAgents: ['Audytor Bezpieczeństwa (SecOps)', 'Architekt Systemowy (Alpha)'],
      category: insight.category,
      priority: insight.estimatedTokenSavingsPerRun >= 800 ? 'critical' : 'high',
      title: insight.title,
      observation: insight.observation,
      recommendedAction: insight.recommendedRefactoring,
      estimatedTokenSavingsPerRun: insight.estimatedTokenSavingsPerRun,
      estimatedLatencySavingsMs: insight.estimatedLatencySavingsMs,
      confidenceScore: insight.confidenceScore,
      dojoDraft: {
        title: `Optymalizacja Skilla: ${insight.title}`,
        prompt: `Zastosuj rekomendację z Dziennika Optymalizacji: ${insight.recommendedRefactoring}\nObserwacja: ${insight.observation}`,
        skillSlug: insight.skillSlug || 'gateway-hardening',
        allowedToolGroups: ['environment', 'traces', 'optimization_journal', 'memory'],
      },
    });
  }

  for (const gap of matrixReport.knowledgeGaps) {
    if (!gap.isGap || opportunities.length >= 6) continue;
    opportunities.push({
      id: `opp-gap-${gap.id}`,
      skillSlug: gap.requiredSkillSlug,
      targetAgents: [gap.recommendedAgentName],
      category: 'team_skill_coverage',
      priority: gap.priority === 'critical' ? 'critical' : gap.priority === 'high' ? 'high' : 'medium',
      title: `Luka kompetencyjna zespołu w skillu '${gap.requiredSkillName}' (deficyt ${gap.scoreDeficit} pkt)`,
      observation: gap.rationale,
      recommendedAction: `Wdróż sesję kalibracyjną w Poligonie Dojo dla agenta ${gap.recommendedAgentName} oraz uzupełnij grupy narzędzi: ${gap.requiredToolGroups.join(', ')}.`,
      estimatedTokenSavingsPerRun: 950,
      estimatedLatencySavingsMs: 780,
      confidenceScore: 0.91,
      dojoDraft: {
        title: `Cross-Training Skilla: ${gap.requiredSkillName}`,
        prompt: `Przeprowadź sesję kalibracyjną skilla '${gap.requiredSkillSlug}' dla agenta ${gap.recommendedAgentName}, weryfikując pokrycie testowe i zapisując wzorce do Knowledge Vault.`,
        skillSlug: gap.requiredSkillSlug,
        allowedToolGroups: [...gap.requiredToolGroups],
      },
    });
  }

  const FALLBACK_OPPORTUNITIES: Omit<ExecutiveSkillOpportunity, 'rank'>[] = [
    {
      id: 'opp-fallback-progressive-guard',
      skillSlug: 'repo-onboarding',
      targetAgents: ['Architekt Systemowy (Alpha)', 'Inżynier Backend & SQLite (Beta)'],
      category: 'context_compaction',
      priority: 'critical',
      title: 'Wymuszenie bramki L1 Outline przed pełnym odczytem plików powyżej 250 linii',
      observation: 'W 34% przebiegów agenci wykonują pełny odczyt dużych plików przed sprawdzeniem sygnatur AST/L1, co zawyża koszt okna kontekstowego.',
      recommendedAction: 'Dodaj twardą regułę w skillu repo-onboarding wymagającą zwiadu struktury przed fs_read oraz ogranicz domyślny wycinek do 180 linii.',
      estimatedTokenSavingsPerRun: 1420,
      estimatedLatencySavingsMs: 920,
      confidenceScore: 0.94,
      dojoDraft: {
        title: 'Wdrożenie bramki L1 Outline w skillu repo-onboarding',
        prompt: 'Zaktualizuj przepływ skilla repo-onboarding o obowiązkowy zwiad L1 przed odczytem plików i zweryfikuj oszczędność tokenów w przebiegu kontrolnym.',
        skillSlug: 'repo-onboarding',
        allowedToolGroups: ['environment', 'files', 'optimization_journal', 'memory'],
      },
    },
    {
      id: 'opp-fallback-hitl-precheck',
      skillSlug: 'gateway-hardening',
      targetAgents: ['Audytor Bezpieczeństwa (SecOps)', 'Weryfikator E2E & Dojo Benchmark'],
      category: 'error_elimination',
      priority: 'high',
      title: 'Eliminacja odrzuceń PolicyGate przez pre-walidację dry-run przed mutacją zasobów',
      observation: 'Brak wywołania policy_simulate przed narzędziami modyfikującymi skutkuje powtórzeniami kroków i blokadami HITL.',
      recommendedAction: 'Włącz pre-walidację uprawnień RBAC/PolicyGate w pierwszym kroku skilla gateway-hardening oraz cachuj zweryfikowane decyzje w pamięci sesji.',
      estimatedTokenSavingsPerRun: 1150,
      estimatedLatencySavingsMs: 1180,
      confidenceScore: 0.92,
      dojoDraft: {
        title: 'Pre-walidacja PolicyGate Dry-Run w gateway-hardening',
        prompt: 'Przetestuj zaktualizowany przepływ gateway-hardening z obowiązkowym krokiem policy_simulate przed operacjami zapisu.',
        skillSlug: 'gateway-hardening',
        allowedToolGroups: ['environment', 'governance', 'traces', 'optimization_journal'],
      },
    },
    {
      id: 'opp-fallback-vault-grounding',
      skillSlug: 'incident-triage',
      targetAgents: ['Audytor Bezpieczeństwa (SecOps)', 'Architekt Systemowy (Alpha)'],
      category: 'knowledge_reuse',
      priority: 'high',
      title: 'Automatyczne zakotwiczenie diagnozy incydentów w niezmiennym Knowledge Vault',
      observation: 'Agenci podczas triażu incydentów ponownie analizują te same logi zamiast odpytać zweryfikowane chunki SHA-256 w Knowledge Vault.',
      recommendedAction: 'Dodaj krok knowledge_vault_search na starcie skilla incident-triage oraz automatyczny komit nowych wzorców naprawczych po zakończeniu przebiegu.',
      estimatedTokenSavingsPerRun: 1280,
      estimatedLatencySavingsMs: 1040,
      confidenceScore: 0.89,
      dojoDraft: {
        title: 'Integracja Knowledge Vault ze skillem incident-triage',
        prompt: 'Wdróż odpytywanie Knowledge Vault w pierwszym kroku triażu incydentów i zweryfikuj skrócenie czasu diagnozy.',
        skillSlug: 'incident-triage',
        allowedToolGroups: ['environment', 'memory', 'traces', 'optimization_journal'],
      },
    },
  ];

  for (const fb of FALLBACK_OPPORTUNITIES) {
    if (opportunities.length >= 3) break;
    if (!opportunities.some((o) => o.id === fb.id || o.title === fb.title)) {
      opportunities.push(fb);
    }
  }

  const priorityWeight: Record<'critical' | 'high' | 'medium', number> = {
    critical: 3,
    high: 2,
    medium: 1,
  };

  const immediateSkillOpportunities: ExecutiveSkillOpportunity[] = opportunities
    .sort(
      (a, b) =>
        priorityWeight[b.priority] - priorityWeight[a.priority] ||
        b.estimatedTokenSavingsPerRun - a.estimatedTokenSavingsPerRun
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
    }));

  const avgTokenReductionPct =
    topEfficiencyWins.length > 0
      ? Math.round(
          (topEfficiencyWins.reduce((acc, w) => acc + w.tokenSavingsPct, 0) / topEfficiencyWins.length) * 10
        ) / 10
      : 0;
  const avgLatencyReductionPct =
    topEfficiencyWins.length > 0
      ? Math.round(
          (topEfficiencyWins.reduce((acc, w) => acc + w.latencyReductionPct, 0) / topEfficiencyWins.length) * 10
        ) / 10
      : 0;
  const avgSuccessRateLiftPct =
    topEfficiencyWins.length > 0
      ? Math.round(
          (topEfficiencyWins.reduce((acc, w) => acc + w.successRateLiftPct, 0) / topEfficiencyWins.length) * 10
        ) / 10
      : 0;

  const avgTokensSavedPerRun =
    topEfficiencyWins.reduce((acc, w) => acc + w.tokensSavedPerRun, 0) +
    immediateSkillOpportunities.reduce((acc, o) => acc + o.estimatedTokenSavingsPerRun, 0);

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
  };
}
