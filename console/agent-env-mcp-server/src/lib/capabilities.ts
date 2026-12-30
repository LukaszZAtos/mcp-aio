/**
 * R12: single source of the capability map. The Markdown document in
 * docs/capability-map.md is generated from CAPABILITY_CATEGORIES, and the
 * capability_lookup tool reads the same data.
 */
import { MCP_CLIENT_PROFILES, TOOL_GROUPS } from '../tools/env.js'
import { CAPABILITY_STATUS_LABELS, pickProductText, type ProductLang } from './product-i18n.js'
import { activeUserLanguage } from './request-lang.js'
import { localizeUserText } from './user-language.js'

export type CapabilityStatus = 'full' | 'partial' | 'none'
export type CapabilityLang = ProductLang
export type CapabilityStatusLabel = string

export interface CapabilityAlternative {
  categoryId: string
  note: string
  tools?: string[]
}

export interface CapabilityCategory {
  id: string
  category: string
  jobs: string
  keywords: string[]
  tools: string[]
  status: CapabilityStatus
  group: string | null
  source: string | null
  limitation: string
  missing?: string
  nearestAlternative?: CapabilityAlternative
}

export interface CapabilityToolMatch {
  name: string
  profiles: string[]
}

export interface CapabilityLookupMatch {
  id: string
  category: string
  status: CapabilityStatus
  statusLabel: CapabilityStatusLabel
  score: number
  tools: CapabilityToolMatch[]
  profiles: string[]
  limitation: string
  missing: string | null
  nearestAlternative: {
    categoryId: string
    category: string
    tools: string[]
    note: string
  } | null
  group: string | null
}

export interface CapabilityLookupResult {
  query: string
  count: number
  matches: CapabilityLookupMatch[]
  hint: string | null
}

const groupTools = (group: string): string[] => TOOL_GROUPS.find((entry) => entry.group === group)?.tools ?? []
const unique = (...lists: string[][]): string[] => [...new Set(lists.flat())]

const OPT_CODE = [
  'agent_efficiency_symbol_skeleton',
  'agent_efficiency_fuzzy_patch',
  'agent_efficiency_verify_grounding',
]
const OPT_PLANNING = ['agent_efficiency_hypothesis_ledger', 'continuous_improvement_experiment']
const OPT_MEMORY = [
  'knowledge_vault_commit',
  'knowledge_vault_list',
  'knowledge_vault_get',
  'knowledge_vault_search',
  'knowledge_vault_verify',
  'ephemeral_memory_sweeper_scan',
  'ephemeral_memory_sweeper_sweep',
  'ephemeral_memory_sweeper_restore',
]
const OPT_MULTI_AGENT = [
  'agent_brainstorming_list_boards',
  'agent_brainstorming_upsert_board',
  'agent_brainstorming_serialize_to_orchestrator',
  'agent_shared_env_bootstrap',
  'agent_blackboard_upsert',
  'agent_blackboard_query',
  'agent_semantic_lock_acquire',
  'agent_semantic_lock_release',
  'agent_consensus_propose',
  'agent_consensus_vote',
  'agent_bundle_list',
  'agent_bundle_assemble',
  'agent_bundle_match_task',
  'agent_presence_heartbeat',
  'agent_task_auction_delegate',
  'agent_playbook_list',
  'agent_playbook_compose',
  'agent_handoff_capsule_create',
  'agent_swarm_help_request',
  'agent_swarm_help_resolve',
  'agent_swarm_toolbelt_federate',
  'agent_state_sync_status',
  'agent_state_sync_broadcast',
  'agent_state_sync_session_reconcile',
  'orchestrator_autonomous_swarm',
  'autonomous_swarm_analytics_report',
  'brainstorming_routing_animate',
  'workflow_dojo_routing_flowchart',
  'persona_modeler_list',
  'persona_modeler_upsert_yaml',
]
const OPT_OBSERVABILITY = [
  'optimization_journal_list',
  'optimization_journal_record',
  'continuous_improvement_cycle',
  'continuous_improvement_report',
  'agent_insight_engine_analyze',
  'cost_attribution_report',
  'cost_attribution_record',
  'cost_attribution_set_budget',
  'cost_predictor_forecast',
  'cost_predictor_configure_alert',
  'agent_efficiency_audit_report',
  'agent_executive_summary',
  'dojo_export_session_report',
  'dojo_compare_runs',
  'mcp_tool_jsonrpc_telemetry',
  'mcp_fleet_overview_report',
  'mcp_fleet_server_analytics',
  'mcp_fleet_export_audit_report',
  'mcp_fleet_health_probe',
  'mcp_fleet_heartbeat_poll',
  'mcp_fleet_disconnect_alerts',
]
const OPT_SKILLS = [
  'skill_prune_analyze',
  'skill_prune_consolidate',
  'skill_matrix_evaluate',
  'skill_matrix_add_requirement',
  'skill_matrix_auto_assign_training',
  'dojo_skill_suggestion_analyze',
  'dojo_skill_suggestion_apply',
  'skills_eval_benchmark_suite',
  'skill_builder_sandbox_validate',
]
const OPT_SECURITY = [
  'auto_compliance_auditor_scan',
  'auto_compliance_auditor_remediate',
  'auto_compliance_auditor_status',
  'mcp_booster_scan_injection',
  'mcp_booster_verify_contracts',
  'agent_health_guardian_scan',
  'agent_health_guardian_reset_retry',
  'agent_health_guardian_logs',
  'agent_env_dependency_doctor',
  'dojo_drift_detector_analyze',
  'dojo_drift_detector_report',
  'dojo_drift_detector_reanchor',
  'agent_behavior_audit_module',
]
const OPT_DISCOVERY = [
  'mcp_universal_registry_register',
  'mcp_universal_registry_query',
  'mcp_universal_registry_resolve_deps',
  'mcp_universal_registry_record_usage',
  'mcp_universal_registry_pull',
  'mcp_universal_registry_verify',
  'agent_setup_list_profiles',
  'agent_setup_apply_profile',
]
const OPT_WORKFLOWS = ['dojo_template_list', 'dojo_template_save', 'dojo_template_deploy']
const ASSIGNED_OPTIMIZATION = new Set(
  unique(
    OPT_CODE,
    OPT_PLANNING,
    OPT_MEMORY,
    OPT_MULTI_AGENT,
    OPT_OBSERVABILITY,
    OPT_SKILLS,
    OPT_SECURITY,
    OPT_DISCOVERY,
    OPT_WORKFLOWS,
  ),
)
const OPT_PLATFORM = groupTools('optimization_journal').filter((tool) => !ASSIGNED_OPTIMIZATION.has(tool))

export const CAPABILITY_CATEGORIES: CapabilityCategory[] = [
  {
    id: 'capability-discovery',
    category: 'Capability discovery and tool routing',
    jobs: 'Ask whether a task is supported, find tools by name, inspect profiles and bridge servers',
    // i18n-data:
    keywords: [
    // i18n-data-end
      'capability', 'capabilities', 'discovery', 'help', 'what can you do', 'what can the server do', 'which tool', 'tool', 'tools',
      'registry', 'bridge', 'profile', 'profiles', 'mcp apps', 'routing', 'server', 'mcp server',
      'server capabilities', 'what can this server do', 'serwer', 'serwera', 'potrafi', 'mo\u017cliwo\u015bci', 'mo\u017cliwosci',
      'serveur', 'serveur mcp', 'que peut faire', 'servidor', 'servidor mcp', 'que puede hacer',
      'fahigkeiten', 'aufgaben', 'welche aufgaben', 'was kann der server', 'capacites', 'capacidades',
      'potrafisz', 'umiesz', 'narz\u0119dzia', 'narzedzia', 'wyb\u00f3r narz\u0119dzia', 'вміє', 'можливості', 'може робити', 'сервер',
    ],
    tools: unique(
      ['capability_lookup', 'tool_search', 'env_overview', 'env_check'],
      groupTools('gateway'),
      groupTools('mcp_apps'),
      groupTools('mcp_bridge'),
      OPT_DISCOVERY,
    ),
    status: 'full',
    group: 'discovery',
    source: '../agent-env-mcp-server/src/tools/discovery.ts',
    limitation: 'Covers tools registered in this server and configured bridges; it does not query an external MCP registry or search the public web.',
  },
  {
    id: 'web-fetch-http',
    category: 'Web fetch and HTTP requests',
    jobs: 'Fetch a known page, call an HTTP API, download a file, verify package names in the npm or PyPI registry',
    // i18n-data:
    keywords: ['web', 'fetch', 'http', 'url', 'download', 'api', 'page', 'request', 'pobierz', 'pobieranie', 'strona', '\u017c\u0105danie', 'zadanie http'],
    // i18n-data-end
    tools: ['web_fetch', 'http_request', 'package_verify'],
    status: 'full',
    group: 'web',
    source: '../agent-env-mcp-server/src/tools/web.ts',
    limitation: 'Fetches caller-supplied URLs with web_fetch/http_request and only fixed npm or PyPI registry metadata with package_verify; http_request can validate local JSON OpenAPI 3.0/3.1 files and preview with dryRun (YAML unsupported), with no search index or automatic page discovery.',
  },
  {
    id: 'web-search',
    category: 'Web search engine',
    jobs: 'Search the web for current pages and results',
    // i18n-data:
    keywords: ['web search', 'search web', 'search engine', 'google', 'bing', 'internet', 'wyszukiwarka', 'wyszukaj w internecie', 'szukaj w sieci', 'aktualne strony'],
    // i18n-data-end
    tools: [],
    status: 'none',
    group: null,
    source: null,
    limitation: 'Web search needs a search API key or an external search service, so it is outside the keyless server.',
    missing: 'No web search engine or index; only direct URL fetch is available.',
    nearestAlternative: {
      categoryId: 'web-fetch-http',
      note: 'Fetch a known URL with web_fetch or call a search API you control with http_request.',
      tools: ['web_fetch', 'http_request'],
    },
  },
  {
    id: 'files-workspace',
    category: 'Files and source navigation',
    jobs: 'List, read, write, edit, grep, pack and delete files inside the workspace or sandbox',
    // i18n-data:
    keywords: ['file', 'files', 'read', 'write', 'edit', 'grep', 'directory', 'path', 'workspace', 'sandbox', 'repo', 'repository', 'pack', 'skeleton', 'artifact', 'plik', 'pliki', 'czytaj', 'edytuj', 'szukaj w plikach', 'katalog', 'repozytorium', 'pakiet'],
    // i18n-data-end
    tools: ['fs_list', 'fs_read', 'fs_write', 'fs_edit', 'fs_grep', 'fs_delete', 'repo_pack'],
    status: 'full',
    group: 'files',
    source: '../agent-env-mcp-server/src/tools/workspace.ts',
    limitation: 'File operations stay inside workspace and sandbox roots with path-traversal protection and write leases. repo_pack is read-only, skips hidden files, node_modules and build output, caps files and bytes, reports partial flags and skipped paths, and keeps full redacted contents in the artifact store for artifact_read and artifact_grep.',
  },
  {
    id: 'document-conversion',
    category: 'Document conversion to Markdown',
    jobs: 'Read PDF, Word, Excel, PowerPoint, HTML, CSV, TSV, JSON or text as Markdown',
    // i18n-data:
    keywords: ['pdf', 'docx', 'xlsx', 'pptx', 'word', 'excel', 'powerpoint', 'markdown', 'convert', 'conversion', 'document', 'html', 'csv', 'tsv', 'json', 'dokument', 'konwersja', 'zamie\u0144', 'odczytaj', 'arkusz', 'prezentacja'],
    // i18n-data-end
    tools: ['doc_to_markdown'],
    status: 'partial',
    group: 'files',
    source: '../agent-env-mcp-server/src/tools/documents.ts',
    limitation: 'Extracts selectable text only; scanned PDFs and images need OCR, and legacy .doc, .xls and .ppt files are not supported.',
    missing: 'OCR for scanned PDFs and images, plus legacy binary Office formats .doc, .xls and .ppt.',
    nearestAlternative: {
      categoryId: 'files-workspace',
      note: 'Use fs_read for plain text and source files, or convert a PDF/DOCX/XLSX/PPTX that contains selectable text.',
      tools: ['fs_read'],
    },
  },
  {
    id: 'archives',
    category: 'Archives and compression',
    jobs: 'List zip, tar, tar.gz or gz entries and read one entry without extracting to disk',
    // i18n-data:
    keywords: ['archive', 'archives', 'zip', 'tar', 'gz', 'gzip', 'tar.gz', 'tgz', 'bundle', 'extract', 'unzip', 'archiwum', 'kompresja', 'rozpakuj', 'spakuj'],
    // i18n-data-end
    tools: ['archive_read'],
    status: 'full',
    group: 'files',
    source: '../agent-env-mcp-server/src/tools/documents.ts',
    limitation: 'Read-only listing and single-entry reads for zip, tar, tar.gz and gz; archive creation and extraction to disk are not supported.',
  },
  {
    id: 'code-intelligence',
    category: 'Code intelligence and symbol search',
    jobs: 'Find symbol definitions, imports, exports and references with confidence, rank dependent files and exported symbols by direct import, re-export, call site or type-only use, map working-tree changed lines, find dead code, duplication, import cycles and complexity hints, read a file outline, patch code safely and verify draft citations offline',
    // i18n-data:
    keywords: ['symbol', 'symbols', 'definition', 'definitions', 'usage', 'usages', 'reference', 'references', 'function', 'class', 'method', 'caller', 'callers', 'callee', 'callees', 'trace', 'impact', 'diff', 'revset', 'affected', 'tests', 'dead code', 'dead export', 'unused', 'duplication', 'duplicate', 'clone', 'cycle', 'cycles', 'complexity', 'hotspot', 'health', 'typescript', 'javascript', 'python', 'code', 'outline', 'skeleton', 'definicja', 'definicje', 'u\u017cycie', 'u\u017cycia', 'uzycia', 'funkcja', 'funkcji', 'kod', 'szukaj symboli', 'znajd\u017a symbol'],
    // i18n-data-end
    tools: unique(['symbol_search', 'symbol_trace', 'code_impact', 'code_health'], OPT_CODE),
    status: 'full',
    group: 'files',
    source: '../agent-env-mcp-server/src/tools/symbols.ts',
    limitation: 'Static text parsing for TypeScript, JavaScript and Python only; symbol_trace reports definitions, imports, exports and references with confidence, and code_impact ranks dependent files and exported symbols by direct_import, re_export, call_site or type_only_use with a fixed deterministic model and low-confidence marks; neither uses type inference or a language server, both miss dynamic imports, string-built paths, path aliases and dynamic metaprogramming, and every hit is a hint, not certainty. Agent_efficiency_verify_grounding checks paths, path:line ranges, tools, memory keys, URLs, outcome/test-run/artifact ids and unsupported sentences offline against explicit turn URLs, recent artifacts, web/http traces and the outcome ledger; it does not fetch live URLs or verify unseen sources.',
  },
  {
    id: 'time-timezones',
    category: 'Time and time zones',
    jobs: 'Get the current time, convert an instant or local time between IANA time zones, check DST and offsets',
    // i18n-data:
    keywords: ['time', 'timezone', 'time zone', 'clock', 'date', 'deadline', 'due', 'dst', 'utc', 'iana', 'offset', 'strefa', 'strefa czasowa', 'czas', 'data', 'godzina', 'termin'],
    // i18n-data-end
    tools: ['time_convert'],
    status: 'full',
    group: 'environment',
    source: '../agent-env-mcp-server/src/tools/time.ts',
    limitation: 'Uses IANA time zones from Intl; it does not schedule jobs, send reminders or store events.',
  },
  {
    id: 'git-pr',
    category: 'Git and pull requests',
    jobs: 'Inspect status, diff and log, create branches and commits, prepare and check pull requests, and report risky repository Git config keys in git_status',
    // i18n-data:
    keywords: ['git', 'commit', 'branch', 'diff', 'log', 'pull request', 'pr', 'merge', 'repo', 'repository', 'github', 'commit', 'ga\u0142\u0105\u017a', 'pull request', 'repozytorium'],
    // i18n-data-end
    tools: unique(groupTools('git'), groupTools('pr')),
    status: 'full',
    group: 'git',
    source: '../agent-env-mcp-server/src/tools/git.ts',
    limitation: 'Covers local git work and the pull-request flow; git_status includes a read-only repoConfigRisk report for local .git/config, .gitmodules, root .gitattributes and hook names, masks token-like values, caps findings and text, does not follow includes, and reports only (it never changes config or runs reported commands); remote GitHub issues, reviews and releases need repository credentials and are not covered.',
  },
  {
    id: 'browser',
    category: 'Browser automation',
    jobs: 'Open pages, click, type, inspect pages and take screenshots with local Chromium',
    // i18n-data:
    keywords: ['browser', 'chromium', 'page', 'click', 'type', 'screenshot', 'navigate', 'inspect', 'web page', 'przegl\u0105darka', 'przegladarka', 'kliknij', 'zrzut ekranu', 'strona'],
    // i18n-data-end
    tools: groupTools('browser'),
    status: 'full',
    group: 'browser',
    source: '../agent-env-mcp-server/src/tools/browser.ts',
    limitation: 'Runs local Chromium sessions only; no hosted browser cloud or remote browser provider is included.',
  },
  {
    id: 'tests-quality',
    category: 'Tests and quality checks',
    jobs: 'Detect a test runner, run tests, parse failures and rerun failed tests',
    // i18n-data:
    keywords: ['test', 'tests', 'runner', 'failure', 'failures', 'rerun', 'pytest', 'vitest', 'jest', 'testy', 'uruchom testy', 'b\u0142\u0105d testu'],
    // i18n-data-end
    tools: groupTools('test'),
    status: 'full',
    group: 'test',
    source: '../agent-env-mcp-server/src/tools/test.ts',
    limitation: 'Runs local test commands that the project already defines; remote CI control and external test services are not included.',
  },
  {
    id: 'memory-rag',
    category: 'Memory, notes, knowledge graph and RAG',
    jobs: 'Save and search memory, build a knowledge graph, index documents, search knowledge vault notes',
    // i18n-data:
    keywords: ['memory', 'remember', 'rag', 'knowledge', 'graph', 'vector', 'notes', 'note', 'embedding', 'recall', 'pami\u0119\u0107', 'pamiec', 'zapami\u0119taj', 'wiedza', 'graf', 'notatki', 'wyszukaj wiedz\u0119'],
    // i18n-data-end
    tools: unique(groupTools('memory'), groupTools('rag'), groupTools('graph'), OPT_MEMORY),
    status: 'full',
    group: 'memory',
    source: '../agent-env-mcp-server/src/tools/memory.ts',
    limitation: 'Data is stored in local files under the agent home; there is no external vector database, graph database or embedding service.',
  },
  {
    id: 'planning-notebook',
    category: 'Planning, tasks and working notebook',
    jobs: 'Plan steps, track tasks and goals, keep short notebook entries with task id, state and hypothesis link, manage handovers',
    // i18n-data:
    keywords: ['plan', 'planning', 'notebook', 'scratchpad', 'working notes', 'shorts notes', 'task', 'tasks', 'todo', 'goal', 'goals', 'handover', 'hypothesis', 'hypotheses', 'sequential', 'planowanie', 'notatnik', 'notatka', 'notatki', 'zadanie', 'zadania', 'cel', 'cele', 'hipoteza', 'kroki'],
    // i18n-data-end
    tools: unique(groupTools('tasks'), ['planning_notebook'], groupTools('goals'), groupTools('handovers'), OPT_PLANNING),
    status: 'full',
    group: 'tasks',
    source: '../agent-env-mcp-server/src/tools/notebook.ts',
    limitation: 'Working notes are short text entries linked to one task and an optional hypothesis; they are not a full document editor and do not replace task or hypothesis records.',
  },
  {
    id: 'multi-agent',
    category: 'Multi-agent orchestration and coordination',
    jobs: 'Coordinate agents, claims and leases, contracts, handoffs, inbox, swarms, blackboards, consensus and shared plans',
    // i18n-data:
    keywords: ['agent', 'agents', 'multi-agent', 'swarm', 'orchestrator', 'delegate', 'handoff', 'inbox', 'lock', 'lease', 'consensus', 'blackboard', 'team', 'parallel', 'agenci', 'zesp\u00f3\u0142', 'koordynacja', 'wsp\u00f3\u0142praca'],
    // i18n-data-end
    tools: unique(
      groupTools('orchestrator'),
      groupTools('agent_self'),
      groupTools('agents'),
      groupTools('dojo_scheduler'),
      OPT_MULTI_AGENT,
    ),
    status: 'full',
    group: 'orchestrator',
    source: '../agent-env-mcp-server/src/tools/orchestrator.ts',
    limitation: 'Coordinates agents and shared files inside this environment; remote agent platforms and cloud sandboxes are not included.',
  },
  {
    id: 'observability-cost',
    category: 'Traces, cost and observability',
    jobs: 'Record and query traces, measure latency and usage, report costs and budgets, inspect fleet telemetry',
    // i18n-data:
    keywords: ['trace', 'traces', 'logs', 'metrics', 'cost', 'costs', 'usage', 'tokens', 'budget', 'price', 'latency', 'fleet', 'observability', 'report', 'koszt', 'koszty', 'dziennik', 'metryki', 'zu\u017cycie', 'bud\u017cet', 'raport'],
    // i18n-data-end
    tools: unique(
      groupTools('traces'),
      groupTools('product'),
      groupTools('outcomes'),
      groupTools('budget'),
      groupTools('routing'),
      groupTools('optimization_advice'),
      OPT_OBSERVABILITY,
    ),
    status: 'full',
    group: 'traces',
    source: '../agent-env-mcp-server/src/tools/telemetry.ts',
    limitation: 'Counts calls, tokens and costs recorded locally by this server; it does not import external provider invoices or remote telemetry.',
  },
  {
    id: 'skills-learning',
    category: 'Skills, evaluation and learning',
    jobs: 'Create and search skills, versions and reflections, run evals, mine trajectories, create and restore state snapshots and promote skills through the gate',
    // i18n-data:
    keywords: ['skill', 'skills', 'instinct', 'instincts', 'instynkt', 'instynkty', 'learn', 'learning', 'promote', 'promotion', 'eval', 'evaluation', 'judge', 'rubric', 'grade', 'advisory', 'model-graded', 'reflection', 'benchmark', 'candidate', 'trajectory', 'backup', 'snapshot', 'snapshots', 'restore', 'recovery', 'zabezpieczenie', 'awaria', 'odzyskanie', 'umiej\u0119tno\u015bci', 'umiejetnosci', 'uczenie', 'ewaluacja', 'promocja', 'odzwierciedlenie'],
    // i18n-data-end
    tools: unique(
      groupTools('skills'),
      groupTools('evolution'),
      groupTools('promotion'),
      groupTools('trajectory'),
      groupTools('evaluation'),
      groupTools('reflections'),
      groupTools('sources'),
      groupTools('instincts'),
      OPT_SKILLS,
    ),
    status: 'full',
    group: 'skills',
    source: '../agent-env-mcp-server/src/tools/skills.ts',
    limitation: 'Stores skills, evaluations and reflections as local files; it does not fine-tune models or publish skills to external marketplaces. eval_judge needs a configured AI provider and is advisory only; deterministic eval_run results win.',
  },
  {
    id: 'sandbox-execution',
    category: 'Sandbox and process execution',
    jobs: 'Run code or shell commands in a sandbox and manage local background processes',
    // i18n-data:
    keywords: ['sandbox', 'run code', 'shell', 'command', 'process', 'processes', 'exec', 'terminal', 'isolate', 'container', 'uruchom kod', 'proces', 'izolacja', 'terminal'],
    // i18n-data-end
    tools: unique(groupTools('sandbox'), groupTools('processes')),
    status: 'full',
    group: 'sandbox',
    source: '../agent-env-mcp-server/src/tools/sandbox.ts',
    limitation: 'Uses local directory or container backends; no remote virtual machine cloud is included.',
  },
  {
    id: 'database',
    category: 'Databases and SQL',
    jobs: 'List local SQLite databases, inspect schemas, run queries and execute SQL',
    // i18n-data:
    keywords: ['sql', 'sqlite', 'database', 'databases', 'db', 'query', 'schema', 'sql query', 'baza', 'bazy', 'zapytanie', 'tabela'],
    // i18n-data-end
    tools: groupTools('sqlite'),
    status: 'partial',
    group: 'sqlite',
    source: '../agent-env-mcp-server/src/tools/sqlite.ts',
    limitation: 'Supports local SQLite files only; external database servers and their drivers or credentials are not included.',
    missing: 'External PostgreSQL, MySQL or MongoDB connections, server drivers and credentials.',
    nearestAlternative: {
      categoryId: 'files-workspace',
      note: 'Use db_query for a local SQLite file, or call a database HTTP API you control with http_request.',
      tools: ['db_query', 'http_request'],
    },
  },
  {
    id: 'cloud-deploy',
    category: 'Cloud deploy, hosting and apps',
    jobs: 'Plan and run console deploys, manage Cloudflare Pages and deploy managed apps',
    // i18n-data:
    keywords: ['deploy', 'deployment', 'cloudflare', 'pages', 'publish', 'release', 'hosting', 'app', 'apps', 'wdro\u017c', 'wdroz', 'wdr\u00f3\u017c', 'hosting', 'aplikacja'],
    // i18n-data-end
    tools: unique(groupTools('deploy'), groupTools('cloudflare'), groupTools('apps')),
    status: 'partial',
    group: 'deploy',
    source: '../agent-env-mcp-server/src/tools/deploy.ts',
    limitation: 'Tools exist, but the operator must supply the deploy credential and target account; no cloud resources are provisioned automatically.',
    missing: 'Automatic cloud account provisioning and credentials; the operator must supply them before deploy_run or pages_deploy can work.',
    nearestAlternative: {
      categoryId: 'cloud-deploy',
      note: 'Inspect the existing deployment or Pages state with deploy_status or pages_status.',
      tools: ['deploy_status', 'pages_status'],
    },
  },
  {
    id: 'ai-inference',
    category: 'AI inference providers',
    jobs: 'List configured AI providers, show models, test a provider and call a completion',
    // i18n-data:
    keywords: ['ai', 'llm', 'model', 'models', 'inference', 'complete', 'completion', 'provider', 'chat', 'generate', 'sztuczna inteligencja', 'model j\u0119zykowy', 'uzupe\u0142nienie'],
    // i18n-data-end
    tools: groupTools('inference'),
    status: 'partial',
    group: 'inference',
    source: '../agent-env-mcp-server/src/tools/inference.ts',
    limitation: 'Model calls need a configured provider and API key or a local endpoint; no hosted inference or model weights are bundled.',
    missing: 'Provider API keys or a local OpenAI-compatible model endpoint; none is bundled with the server.',
    nearestAlternative: {
      categoryId: 'web-fetch-http',
      note: 'Call your own OpenAI-compatible endpoint with http_request when you have a URL and credentials.',
      tools: ['http_request'],
    },
  },
  {
    id: 'workflows-prompts',
    category: 'Workflows, prompts, automations and templates',
    jobs: 'Save prompts, run saved workflows, manage cron and webhook automations and dojo templates',
    // i18n-data:
    keywords: ['workflow', 'workflows', 'pipeline', 'prompt', 'prompts', 'template', 'templates', 'schedule', 'cron', 'webhook', 'automation', 'automations', 'playbook', 'szablon', 'harmonogram', 'automatyzacja', 'przep\u0142yw'],
    // i18n-data-end
    tools: unique(groupTools('workflows'), groupTools('prompts'), groupTools('automations'), OPT_WORKFLOWS),
    status: 'full',
    group: 'workflows',
    source: '../agent-env-mcp-server/src/tools/workflows.ts',
    limitation: 'Runs saved workflows, prompts and schedules inside this server; external automation platforms such as n8n are not integrated.',
  },
  {
    id: 'artifacts',
    category: 'Artifacts and large outputs',
    jobs: 'List and read saved large tool outputs, grep their content and delete old artifacts',
    // i18n-data:
    keywords: ['artifact', 'artifacts', 'spill', 'large output', 'output', 'outputs', 'context guard', 'artefakt', 'artefakty', 'du\u017cy wynik'],
    // i18n-data-end
    tools: groupTools('artifacts'),
    status: 'full',
    group: 'artifacts',
    source: '../agent-env-mcp-server/src/tools/artifacts.ts',
    limitation: 'Artifacts are local files under the home artifacts directory; there is no cloud object storage.',
  },
  {
    id: 'governance-security',
    category: 'Governance, security and audit',
    jobs: 'Check policies, simulate rules, manage secrets and tokens, scan text, files or a staged diff for credentials, build and verify audit bundles, scan compliance and provider injection risks',
    // i18n-data:
    keywords: ['governance', 'security', 'audit', 'policy', 'policies', 'secret', 'secrets', 'token', 'tokens', 'permission', 'compliance', 'injection', 'scan', 'credential', 'credentials', 'leak', 'staged diff', 'secret scan', 'drift', 'health', 'bezpiecze\u0144stwo', 'bezpieczenstwo', 'polityka', 'audyt', 'sekret', 'uprawnienia', 'zgodno\u015b\u0107'],
    // i18n-data-end
    tools: unique(groupTools('governance'), groupTools('audit'), groupTools('secrets'), groupTools('tokens'), OPT_SECURITY),
    status: 'full',
    group: 'governance',
    source: '../agent-env-mcp-server/src/tools/secrets.ts',
    limitation: 'Policies, secrets and audit bundles stay local to this server; there is no external identity provider, SIEM or secrets vault. secret_scan uses local static rules for common credential formats, returns redacted findings only and does not catch every secret type.',
  },
  {
    id: 'live-docs',
    category: 'Live documentation lookup',
    jobs: 'Fetch current library and framework docs from a live documentation index',
    // i18n-data:
    keywords: ['documentation', 'docs', 'library docs', 'api docs', 'context7', 'reference docs', 'dokumentacja', 'dokumentacje', 'dokumentacji', 'biblioteka'],
    // i18n-data-end
    tools: [],
    status: 'none',
    group: null,
    source: null,
    limitation: 'A live documentation index needs an external docs server or API key, so it is outside the keyless server.',
    missing: 'A live documentation index such as Context7; no remote docs server is bundled.',
    nearestAlternative: {
      categoryId: 'web-fetch-http',
      note: 'Fetch a known documentation URL with web_fetch.',
      tools: ['web_fetch'],
    },
  },
  {
    id: 'external-connectors',
    category: 'Email, calendar, chat, payments, maps and media generation',
    jobs: 'Send email, create calendar events, post chat messages, charge payments, look up maps or generate images and video',
    // i18n-data:
    keywords: ['email', 'mail', 'maila', 'calendar', 'event', 'meeting', 'chat', 'slack', 'payments', 'payment', 'stripe', 'maps', 'map', 'images', 'image', 'video', 'media', 'generate image', 'kalendarz', 'wydarzenie', 'p\u0142atno\u015bci', 'platnosci', 'mapy', 'zdj\u0119cia', 'zdjecia', 'obrazy', 'film', 'wiadomo\u015b\u0107'],
    // i18n-data-end
    tools: [],
    status: 'none',
    group: null,
    source: null,
    limitation: 'These connectors require external accounts, API keys or third-party services and are outside the keyless server.',
    missing: 'Email, calendar, chat, payment, maps and media generation connectors, each needing an external account or API key.',
    nearestAlternative: {
      categoryId: 'web-fetch-http',
      note: 'Call an API you control with http_request, or fetch a known URL with web_fetch.',
      tools: ['http_request', 'web_fetch'],
    },
  },
  {
    id: 'optimization-platform',
    category: 'Agent optimization and platform utilities',
    jobs: 'Analyze patterns and ROI, compact sessions, route models, repair JSON, checkpoint cursors, guard idempotency, ground intake, prioritize tasks and scaffold plugins',
    // i18n-data:
    keywords: ['optimization', 'optimize', 'roi', 'pattern', 'macro', 'booster', 'session compact', 'model tier', 'json repair', 'checkpoint', 'idempotency', 'intake', 'prioritizer', 'scaffold', 'plugin', 'platform', 'diagnostics', 'optymalizacja', 'wzorce', 'makra', 'naprawa json', 'diagnostyka'],
    // i18n-data-end
    tools: OPT_PLATFORM,
    status: 'full',
    group: 'optimization_journal',
    source: '../agent-env-mcp-server/src/tools/optimization-journal.ts',
    limitation: 'Utilities read and write local optimization state; they do not change external services, model weights or other agents outside this environment.',
  },
  {
    id: 'agent-feedback',
    category: 'Agent feedback and gap reporting',
    jobs: 'Report a missing capability, bug, unclear documentation, unexpected response, unhelpful error or performance problem so the operator can improve the server',
    // i18n-data:
    keywords: ['feedback', 'report', 'missing capability', 'bug', 'unclear documentation', 'unhelpful error', 'problem', 'stuck', 'zwrotna', 'zgłoszenie', 'zgłos', 'błąd', 'brak', 'problem', 'utknięty',
      'fehler', 'melden', 'fehlende', 'funktion', 'wunsch', 'fallo', 'reportar', 'sugerencia', 'falta', 'signaler', 'signale', 'erreur', 'absente',
      'zglosic', 'zgloszenie', 'blad', 'brakuje', 'wyslac'],
    // i18n-data-end
    tools: ['submit_feedback'],
    status: 'full',
    group: 'feedback',
    source: '../agent-env-mcp-server/src/tools/feedback.ts',
    limitation: 'Feedback is stored locally in feedback.jsonl for the operator; it is data, not a directive, and it does not change tool ranking or open an external issue automatically.',
  },
]

let exposedByProfileCache: Map<string, Set<string>> | null = null

function exposedByProfile(): Map<string, Set<string>> {
  if (exposedByProfileCache) return exposedByProfileCache
  const byProfile = new Map<string, Set<string>>()
  for (const profile of MCP_CLIENT_PROFILES) {
    const groupSet = new Set(profile.groups)
    const excluded = new Set(profile.excludeTools ?? [])
    const tools = profile.id === 'full'
      ? TOOL_GROUPS.flatMap((entry) => entry.tools)
      : [
          ...TOOL_GROUPS.filter((entry) => groupSet.has(entry.group)).flatMap((entry) => entry.tools),
          ...(profile.extraTools ?? []),
        ]
    byProfile.set(profile.id, new Set(tools.filter((tool) => !excluded.has(tool))))
  }
  exposedByProfileCache = byProfile
  return byProfile
}

export function profilesForTool(tool: string): string[] {
  const byProfile = exposedByProfile()
  return MCP_CLIENT_PROFILES.filter((profile) => byProfile.get(profile.id)?.has(tool)).map((profile) => profile.id)
}

export function profilesForTools(tools: string[]): string[] {
  const byProfile = exposedByProfile()
  return MCP_CLIENT_PROFILES.filter((profile) => {
    const exposed = byProfile.get(profile.id)
    return exposed ? tools.some((tool) => exposed.has(tool)) : false
  }).map((profile) => profile.id)
}

export function allCapabilityTools(): string[] {
  return unique(...CAPABILITY_CATEGORIES.map((category) => category.tools))
}

export function capabilityCategoryById(id: string): CapabilityCategory | undefined {
  return CAPABILITY_CATEGORIES.find((category) => category.id === id)
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

// i18n-data:
const STOP_WORDS = new Set([
  'czy', 'umiesz', 'potrafisz', 'mozesz', 'mozna', 'jak', 'gdzie', 'co', 'zrobic', 'zrob', 'i', 'w', 'na',
  'do', 'od', 'dla', 'z', 'ze', 'o', 'the', 'can', 'you', 'do', 'does', 'how', 'what', 'where', 'is',
  'are', 'to', 'a', 'an', 'of', 'for', 'with', 'and', 'or', 'in', 'on', 'my', 'me', 'need', 'want', 'please',
  'some', 'any', 'this', 'that', 'there', 'have', 'has', 'using', 'use', 'about', 'czy', 'jest', 'sa', 's\u0105',
  'le', 'la', 'les', 'des', 'du', 'de', 'un', 'une', 'et', 'non', 'pour', 'dans', 'sur', 'avec', 'est', 'sont',
])
// i18n-data-end

function tokensOf(text: string): string[] {
  return normalize(text)
    .split(' ')
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token))
}

function scoreCategory(category: CapabilityCategory, query: string, queryTokens: string[]): number {
  const normalizedQuery = normalize(query)
  const id = normalize(category.id)
  const title = normalize(category.category)
  const keywords = category.keywords.map(normalize)
  let score = 0
  if (normalizedQuery === id || normalizedQuery === title) score += 100
  if (title.includes(normalizedQuery) || id.includes(normalizedQuery)) score += 24

  const titleText = title
  const jobsText = normalize(category.jobs)
  const keywordText = keywords.join(' ')
  const toolsText = normalize(category.tools.join(' '))
  const noteText = normalize(
    `${category.limitation} ${category.missing ?? ''} ${category.nearestAlternative?.note ?? ''} ${category.group ?? ''}`,
  )
  for (const token of queryTokens) {
    if (titleText.includes(token)) score += 8
    if (keywordText.includes(token)) score += 7
    if (jobsText.includes(token)) score += 4
    if (toolsText.includes(token)) score += 4
    if (noteText.includes(token)) score += 1
    // Polish and English inflections rarely share the whole word; a shared
    // four-letter stem is enough for words such as "definicja"/"definicje".
    if (token.length >= 5) {
      const stem = token.slice(0, 5)
      if (keywordText.includes(stem)) score += 3
      if (titleText.includes(stem)) score += 2
    }
  }
  return score
}

export function lookupCapabilities(query: string, limit = 3, lang: CapabilityLang = 'en'): CapabilityLookupResult {
  const trimmed = query.trim()
  if (!trimmed) throw new Error('query is required. Pass a natural-language question or a category name.')
  const tokens = tokensOf(trimmed)
  const normalized = normalize(trimmed)
  const scored = CAPABILITY_CATEGORIES.map((category, order) => ({
    category,
    order,
    score: scoreCategory(category, trimmed, tokens),
  }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, Math.max(1, Math.min(10, limit)))

  const matches: CapabilityLookupMatch[] = scored.map(({ category, score }) => {
    const tools = category.tools.map((name) => ({ name, profiles: profilesForTool(name) }))
    let nearestAlternative: CapabilityLookupMatch['nearestAlternative'] = null
    if (category.status !== 'full' && category.nearestAlternative) {
      const target = capabilityCategoryById(category.nearestAlternative.categoryId)
      const altTools = category.nearestAlternative.tools ?? target?.tools ?? []
      nearestAlternative = {
        categoryId: category.nearestAlternative.categoryId,
        category: target?.category ?? category.nearestAlternative.categoryId,
        tools: altTools,
        note: category.nearestAlternative.note,
      }
    }
    return {
      id: category.id,
      category: category.category,
      status: category.status,
      statusLabel: pickProductText(CAPABILITY_STATUS_LABELS[category.status], lang),
      score: Math.round(score * 10) / 10,
      tools,
      profiles: profilesForTools(category.tools),
      limitation: category.limitation,
      missing: category.status === 'full' ? null : (category.missing ?? null),
      nearestAlternative,
      group: category.group,
    }
  })
  return {
    query: trimmed,
    count: matches.length,
    matches,
    hint: matches.length === 0
      ? (() => {
          const hint = 'No capability category matched the query. Try a task word such as PDF, archive, symbol, notebook, browser, memory, database, deploy or search.'
          const active = activeUserLanguage()
          return active && active !== 'en' ? localizeUserText(hint, active) : hint
        })()
      : null,
  }
}

const toolCategoriesCache = new Map<string, CapabilityCategory[]>()
const TOOL_CATEGORIES_CACHE_MAX = 1024

/** R13: capability categories that list a tool. Shared by tool_search ranking. */
export function capabilityCategoriesForTool(toolName: string): CapabilityCategory[] {
  const cached = toolCategoriesCache.get(toolName)
  if (cached) return cached
  const found = CAPABILITY_CATEGORIES.filter((category) => category.tools.includes(toolName))
  if (toolCategoriesCache.size >= TOOL_CATEGORIES_CACHE_MAX) toolCategoriesCache.clear()
  toolCategoriesCache.set(toolName, found)
  return found
}

/** R13: category keywords and jobs inherited by a tool in tool_search. */
export function capabilityKeywordsForTool(toolName: string): string[] {
  const words = new Set<string>()
  for (const category of capabilityCategoriesForTool(toolName)) {
    words.add(category.category)
    words.add(category.jobs)
    for (const keyword of category.keywords) words.add(keyword)
  }
  return [...words]
}

/** R13: nearest category for an empty search, always non-null. */
export function nearestCapability(query: string): CapabilityCategory {
  const trimmed = query.trim()
  const fallback = capabilityCategoryById('capability-discovery') ?? CAPABILITY_CATEGORIES[0]!
  if (!trimmed) return fallback
  const tokens = tokensOf(trimmed)
  const scored = CAPABILITY_CATEGORIES.map((category, order) => ({
    category,
    order,
    score: scoreCategory(category, trimmed, tokens),
  })).sort((a, b) => b.score - a.score || a.order - b.order)
  if (scored[0] && scored[0].score > 0) return scored[0].category
  const queryWords = normalize(trimmed).split(' ').filter((word) => word.length >= 3)
  const overlap = CAPABILITY_CATEGORIES.map((category, order) => {
    const text = normalize(`${category.category} ${category.jobs} ${category.keywords.join(' ')} ${category.tools.join(' ')}`)
    return { category, order, score: queryWords.filter((word) => text.includes(word)).length }
  }).sort((a, b) => b.score - a.score || a.order - b.order)
  return overlap[0] && overlap[0].score > 0 ? overlap[0].category : fallback
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

export function renderCapabilityMapMarkdown(): string {
  const toolCount = allCapabilityTools().length
  const groupCount = TOOL_GROUPS.length
  const lines: string[] = [
    '# Capability map',
    '',
    `Generated from \`console/agent-env-mcp-server/src/lib/capabilities.ts\`; do not edit by hand. Run \`npm run capability-map -- --write\` from \`console/\` after changing the data.`,
    '',
    `Comparison of common agent task categories against all ${toolCount} tools in ${groupCount} groups. Sources for the categories: the official MCP registry categories and the most used community servers (filesystem, fetch, git, memory, sequential thinking, time, MarkItDown, Context7, Playwright/Chrome DevTools, GitHub, Serena, n8n, MCP Toolbox for databases).`,
    '',
    'Status labels: `full` means a keyless tool performs the task; `partial` means a tool covers part of it, or needs a credential or external service; `none` means no tool covers it. The `capability_lookup` tool returns the same categories with a localized `statusLabel` in the request language (English default: full, partial, none; the matching label in Polish, German, Spanish, French or Ukrainian).',
    '',
    'Tool discovery on the `gateway` profile: `tool_search` accepts a natural-language query and returns up to 8 compact hits (name, a one-sentence description, whenToUse), and `tool_describe` returns the full input schema and an example call for up to 5 tool names, so an agent can find and call any tool without loading the full catalogue. Ranking uses these same capability categories and keywords. See [tool-discovery.md](tool-discovery.md) for an example, the cost table and the 48-query evaluation.',
    '',
    'Group links point at the source file that registers the group. The catalogue table is in [README.md](../README.md).',
    '',
    '| Task category | Example agent jobs | Tools | Status | Profiles | Group | Limitation and nearest alternative |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const category of CAPABILITY_CATEGORIES) {
    const tools = category.tools.length > 0 ? category.tools.map((tool) => `\`${tool}\``).join(', ') : '—'
    const profiles = profilesForTools(category.tools).length > 0
      ? profilesForTools(category.tools).map((profile) => `\`${profile}\``).join(', ')
      : '—'
    const group = category.group && category.source ? `[${category.group}](${category.source})` : '—'
    const notes: string[] = [category.limitation]
    if (category.status !== 'full' && category.missing) notes.push(`Missing: ${category.missing}`)
    if (category.status !== 'full' && category.nearestAlternative) {
      const target = capabilityCategoryById(category.nearestAlternative.categoryId)
      const altTools = category.nearestAlternative.tools ?? target?.tools ?? []
      notes.push(
        `Nearest alternative: ${target?.category ?? category.nearestAlternative.categoryId} (${altTools.map((tool) => `\`${tool}\``).join(', ')}): ${category.nearestAlternative.note}`,
      )
    }
    lines.push(
      `| ${escapeCell(category.category)} | ${escapeCell(category.jobs)} | ${escapeCell(tools)} | ${category.status} | ${escapeCell(profiles)} | ${group} | ${escapeCell(notes.join(' '))} |`,
    )
  }
  lines.push('')
  lines.push('## Coverage checks')
  lines.push('')
  lines.push(`- Categories: ${CAPABILITY_CATEGORIES.length}.`)
  lines.push(`- Distinct tools covered: ${toolCount}; every tool in the full-profile snapshot must appear in at least one category, and every tool listed in a category must exist in the snapshot.`)
  lines.push('- Status rules, missing parts, nearest alternatives, limitations, profiles and this document all come from the same data module; `console/tests/capabilities.test.ts` checks the document and the snapshot.')
  lines.push('')
  return lines.join('\n')
}
