import type { WorkflowStepDefinition } from '../store/workflows.js'

export type ProfessionalWorkflowDomain =
  | 'engineering'
  | 'qa_e2e'
  | 'security'
  | 'frontend_ux'
  | 'backend_api'
  | 'devops_release'
  | 'debugging'
  | 'data_sql'
  | 'web_research'
  | 'ai_evals'
  | 'architecture_docs'
  | 'incident_response'

export interface ProfessionalWorkflowTemplate {
  id: string
  domain: ProfessionalWorkflowDomain
  domainLabel: string
  name: string
  description: string
  rigorLevel: 'standard' | 'strict' | 'critical'
  estimatedDurationSec: number
  keywords: string[]
  recommendedInputs: Array<{ key: string; label: string; placeholder: string; required: boolean }>
  verificationGates: string[]
  tags: string[]
  steps: WorkflowStepDefinition[]
}

export interface WorkflowMatchResult {
  template: ProfessionalWorkflowTemplate
  score: number
  confidence: 'high' | 'medium' | 'baseline'
  matchedSignals: string[]
  rationale: string
}

export const PROFESSIONAL_WORKFLOW_CATALOG: ProfessionalWorkflowTemplate[] = [
  {
    id: 'pro_fullstack_delivery',
    domain: 'engineering',
    domainLabel: 'Inżynieria Oprogramowania',
    name: 'Full-Stack Feature Delivery & Verification Gate',
    description:
      'Kompletny cykl oddania nowej funkcji: przegląd zmian Git, walidacja typów TypeScript, statyczny skan bezpieczeństwa oraz zapisanie podsumowania gotowości w pamięci.',
    rigorLevel: 'strict',
    estimatedDurationSec: 25,
    keywords: [
      'feature', 'funkcj', 'implement', 'wdroz', 'kod', 'code', 'fullstack', 'full-stack',
      'typescript', 'react', 'node', 'refactor', 'refaktor', 'pr', 'pull request', 'commit', 'deliver', 'zadanie',
    ],
    recommendedInputs: [
      { key: 'featureName', label: 'Nazwa funkcji / zadania', placeholder: 'np. Panel raportowania MCP', required: true },
    ],
    verificationGates: ['verify_diff_review', 'verify_typecheck', 'verify_security_static'],
    tags: ['engineering', 'delivery', 'verification', 'pro'],
    steps: [
      {
        id: 'diff_review',
        title: 'Przegląd zmian Git i higiena kodu',
        kind: 'mcp_tool',
        toolName: 'verify_diff_review',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'typecheck',
        title: 'Walidacja typów TypeScript (tsc --noEmit)',
        kind: 'mcp_tool',
        toolName: 'verify_typecheck',
        toolArgs: {},
        continueOnError: false,
      },
      {
        id: 'security_scan',
        title: 'Statyczny skan bezpieczeństwa i sekretów',
        kind: 'mcp_tool',
        toolName: 'verify_security_static',
        toolArgs: {},
        continueOnError: false,
      },
      {
        id: 'record_handover',
        title: 'Zapisz raport gotowości w pamięci trwałej',
        kind: 'mcp_tool',
        toolName: 'memory_set',
        toolArgs: {
          key: 'delivery/latest-verification',
          value:
            'Zadanie: {{inputs.featureName}}\n\nTypecheck: {{steps.typecheck.status}}\nSecurity: {{steps.security_scan.status}}\n\nDiff:\n{{steps.diff_review.output}}',
          tags: ['delivery', 'verified'],
        },
        continueOnError: false,
      },
    ],
  },
  {
    id: 'pro_qa_e2e_browser',
    domain: 'qa_e2e',
    domainLabel: 'QA, Testy i E2E',
    name: 'End-to-End QA & Browser Verification Suite',
    description:
      'Weryfikacja działającej aplikacji w prawdziwym Chromium CDP: test E2E (zero błędów konsoli/sieci, responsywność), audyt dostępności WCAG oraz weryfikacja kontraktu HTTP.',
    rigorLevel: 'strict',
    estimatedDurationSec: 30,
    keywords: [
      'test', 'qa', 'e2e', 'regresj', 'regression', 'browser', 'przegladark', 'klik',
      'playwright', 'chromium', 'weryfik', 'sprawdz dzialanie', 'smoke', 'assertion', 'end-to-end',
    ],
    recommendedInputs: [
      { key: 'targetUrl', label: 'Docelowy URL do testów E2E', placeholder: 'https://example.com', required: true },
      { key: 'expectedText', label: 'Oczekiwany tekst na stronie', placeholder: 'np. Example Domain', required: false },
    ],
    verificationGates: ['verify_http_contract', 'verify_ui_browser_e2e', 'verify_accessibility'],
    tags: ['qa', 'e2e', 'browser', 'testing', 'pro'],
    steps: [
      {
        id: 'http_check',
        title: 'Weryfikacja kontraktu HTTP i czasu odpowiedzi',
        kind: 'mcp_tool',
        toolName: 'verify_http_contract',
        toolArgs: { url: '{{inputs.targetUrl}}', expectedStatus: 200, maxLatencyMs: 5000 },
        continueOnError: false,
      },
      {
        id: 'browser_e2e',
        title: 'Test E2E w Chromium (konsola, sieć, układ Desktop+Mobile)',
        kind: 'mcp_tool',
        toolName: 'verify_ui_browser_e2e',
        toolArgs: { url: '{{inputs.targetUrl}}', expectedText: '{{inputs.expectedText}}', checkResponsive: true },
        continueOnError: false,
      },
      {
        id: 'wcag_audit',
        title: 'Audyt dostępności WCAG (ARIA, alt, etykiety, nagłówki)',
        kind: 'mcp_tool',
        toolName: 'verify_accessibility',
        toolArgs: { url: '{{inputs.targetUrl}}' },
        continueOnError: true,
      },
    ],
  },
  {
    id: 'pro_security_audit',
    domain: 'security',
    domainLabel: 'Bezpieczeństwo i Hardening',
    name: 'Application Security & Threat Hardening Audit',
    description:
      'Głęboki audyt bezpieczeństwa: skan sekretów i niebezpiecznych wywołań w kodzie, przegląd zmian Git oraz weryfikacja spójności środowiska i konfiguracji.',
    rigorLevel: 'critical',
    estimatedDurationSec: 20,
    keywords: [
      'secur', 'bezpieczen', 'audit', 'audyt', 'xss', 'sqli', 'ssrf', 'csrf', 'auth', 'oauth',
      'token', 'secret', 'sekret', 'harden', 'pentest', 'podatnosc', 'vulnerab', 'rbac', 'owasp',
    ],
    recommendedInputs: [
      { key: 'scopeDir', label: 'Katalog docelowy skanu (opcjonalnie)', placeholder: 'np. src', required: false },
    ],
    verificationGates: ['verify_security_static', 'verify_diff_review', 'env_overview'],
    tags: ['security', 'hardening', 'audit', 'pro'],
    steps: [
      {
        id: 'static_security',
        title: 'Skan statyczny (sekrety, XSS, shell exec, CORS, unsafe URLs)',
        kind: 'mcp_tool',
        toolName: 'verify_security_static',
        toolArgs: { targetDir: '{{inputs.scopeDir}}' },
        continueOnError: false,
      },
      {
        id: 'diff_hygiene',
        title: 'Sprawdzenie niezatwierdzonych zmian i artefaktów',
        kind: 'mcp_tool',
        toolName: 'verify_diff_review',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'save_audit',
        title: 'Zapisz raport bezpieczeństwa w pamięci',
        kind: 'mcp_tool',
        toolName: 'memory_set',
        toolArgs: {
          key: 'security/audit-latest',
          value: 'Security Static Scan:\n{{steps.static_security.output}}',
          tags: ['security', 'audit'],
        },
        continueOnError: false,
      },
    ],
  },
  {
    id: 'pro_frontend_a11y_audit',
    domain: 'frontend_ux',
    domainLabel: 'Frontend, UI/UX i Dostępność',
    name: 'Frontend UI Polish, Responsive & WCAG Audit',
    description:
      'Kompleksowa kontrola warstwy UI: weryfikacja przepełnienia poziomego na Mobile i Desktop, audyt WCAG/ARIA w Chromium oraz skan braku inline styles i błędów typów.',
    rigorLevel: 'strict',
    estimatedDurationSec: 28,
    keywords: [
      'frontend', 'ui', 'ux', 'design', 'css', 'tailwind', 'layout', 'uklad', 'respons', 'mobile',
      'wcag', 'a11y', 'dostepnosc', 'accessibility', 'kontrast', 'widok', 'view', 'komponent', 'component', 'wykres',
    ],
    recommendedInputs: [
      { key: 'targetUrl', label: 'URL strony UI do audytu', placeholder: 'https://example.com', required: true },
    ],
    verificationGates: ['verify_ui_browser_e2e', 'verify_accessibility', 'verify_security_static'],
    tags: ['frontend', 'ui', 'wcag', 'responsive', 'pro'],
    steps: [
      {
        id: 'responsive_e2e',
        title: 'Weryfikacja układu Desktop + Mobile w Chromium',
        kind: 'mcp_tool',
        toolName: 'verify_ui_browser_e2e',
        toolArgs: { url: '{{inputs.targetUrl}}', checkResponsive: true },
        continueOnError: false,
      },
      {
        id: 'wcag_check',
        title: 'Audyt dostępności WCAG i hierarchii nagłówków',
        kind: 'mcp_tool',
        toolName: 'verify_accessibility',
        toolArgs: { url: '{{inputs.targetUrl}}' },
        continueOnError: false,
      },
      {
        id: 'ui_hygiene',
        title: 'Skan higieny UI (inline styles, alert/open, XSS)',
        kind: 'mcp_tool',
        toolName: 'verify_security_static',
        toolArgs: { targetDir: 'src' },
        continueOnError: true,
      },
    ],
  },
  {
    id: 'pro_backend_api_reliability',
    domain: 'backend_api',
    domainLabel: 'Backend, API i Kontrakty',
    name: 'Backend API Contract & Reliability Verification',
    description:
      'Sprawdzenie stabilności warstwy serwerowej: test kontraktu HTTP i opóźnień SLA, weryfikacja typów backendu oraz skan bezpieczeństwa tras API.',
    rigorLevel: 'strict',
    estimatedDurationSec: 22,
    keywords: [
      'backend', 'api', 'rest', 'endpoint', 'serwer', 'server', 'express', 'json-rpc', 'mcp',
      'kontrakt', 'contract', 'webhook', 'sla', 'latency', 'route', 'trasa', 'middleware',
    ],
    recommendedInputs: [
      { key: 'endpointUrl', label: 'URL endpointu API do weryfikacji', placeholder: 'https://httpbin.org/get', required: true },
    ],
    verificationGates: ['verify_http_contract', 'verify_typecheck', 'verify_security_static'],
    tags: ['backend', 'api', 'reliability', 'pro'],
    steps: [
      {
        id: 'api_contract',
        title: 'Test kontraktu HTTP (status, nagłówki, SLA)',
        kind: 'mcp_tool',
        toolName: 'verify_http_contract',
        toolArgs: { url: '{{inputs.endpointUrl}}', expectedStatus: 200, maxLatencyMs: 3000 },
        continueOnError: false,
      },
      {
        id: 'backend_types',
        title: 'Walidacja typów TypeScript całego projektu',
        kind: 'mcp_tool',
        toolName: 'verify_typecheck',
        toolArgs: {},
        continueOnError: false,
      },
      {
        id: 'api_security',
        title: 'Skan bezpieczeństwa tras i zapytań',
        kind: 'mcp_tool',
        toolName: 'verify_security_static',
        toolArgs: {},
        continueOnError: false,
      },
    ],
  },
  {
    id: 'pro_release_readiness',
    domain: 'devops_release',
    domainLabel: 'DevOps i Release Gate',
    name: 'Production Release Readiness & GO/NO-GO Gate',
    description:
      'Ostateczna bramka przed wdrożeniem na produkcję: czysty przegląd Git, pełna bramka weryfikacji (typecheck + build + security) i zapis decyzji GO/NO-GO.',
    rigorLevel: 'critical',
    estimatedDurationSec: 45,
    keywords: [
      'release', 'deploy', 'wdrozeni', 'produkcj', 'production', 'ci', 'cd', 'devops', 'build',
      'publikacj', 'cloudflare', 'ship', 'go/no-go', 'pre-flight', 'wydanie',
    ],
    recommendedInputs: [
      { key: 'releaseVersion', label: 'Wersja / etykieta wydania', placeholder: 'np. v2.6.0-rc1', required: true },
    ],
    verificationGates: ['verify_work_gate', 'verify_build', 'verify_typecheck', 'verify_security_static'],
    tags: ['devops', 'release', 'build', 'gate', 'pro'],
    steps: [
      {
        id: 'master_gate',
        title: 'Uruchom pełną bramkę jakości (typecheck + build + security + diff)',
        kind: 'mcp_tool',
        toolName: 'verify_work_gate',
        toolArgs: { runTypecheck: true, runBuild: true, runSecurity: true, runDiff: true },
        continueOnError: false,
      },
      {
        id: 'release_log',
        title: 'Zarejestruj wynik bramki wydania w pamięci',
        kind: 'mcp_tool',
        toolName: 'memory_set',
        toolArgs: {
          key: 'release/latest-gate',
          value: 'Wydanie: {{inputs.releaseVersion}}\n\nWynik bramki:\n{{steps.master_gate.output}}',
          tags: ['release', 'gate'],
        },
        continueOnError: false,
      },
    ],
  },
  {
    id: 'pro_bug_triage_rca',
    domain: 'debugging',
    domainLabel: 'Debugowanie i Root-Cause Analysis',
    name: 'Systematic Bug Triage & Root-Cause Pipeline',
    description:
      'Ustrukturyzowane dochodzenie błędu: przegląd ostatnich zmian Git, analiza śladów agenta, walidacja typów i zapisanie hipotezy przyczyny źródłowej.',
    rigorLevel: 'standard',
    estimatedDurationSec: 18,
    keywords: [
      'bug', 'blad', 'error', 'fix', 'napraw', 'crash', 'awari', 'debug', 'rca', 'root cause',
      'dlaczego nie dziala', 'exception', 'wyjatek', '500', '404', 'troubleshoot', 'diagnoz',
    ],
    recommendedInputs: [
      { key: 'symptom', label: 'Opis objawu błędu', placeholder: 'np. HTTP 500 przy zapisie konfiguracji', required: true },
    ],
    verificationGates: ['verify_diff_review', 'verify_typecheck', 'trace_query'],
    tags: ['debugging', 'rca', 'triage', 'pro'],
    steps: [
      {
        id: 'git_changes',
        title: 'Sprawdź ostatnie zmiany w repozytorium',
        kind: 'mcp_tool',
        toolName: 'verify_diff_review',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'type_diag',
        title: 'Sprawdź błędy kompilacji i typów',
        kind: 'mcp_tool',
        toolName: 'verify_typecheck',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'recent_traces',
        title: 'Pobierz ostatnie ślady wykonania narzędzi',
        kind: 'mcp_tool',
        toolName: 'trace_query',
        toolArgs: { limit: 15 },
        continueOnError: true,
      },
      {
        id: 'save_rca',
        title: 'Zapisz wstępny raport RCA w pamięci',
        kind: 'mcp_tool',
        toolName: 'memory_set',
        toolArgs: {
          key: 'rca/latest-triage',
          value: 'Objaw: {{inputs.symptom}}\n\nTypecheck: {{steps.type_diag.status}}\nDiff:\n{{steps.git_changes.output}}',
          tags: ['rca', 'debugging'],
        },
        continueOnError: false,
      },
    ],
  },
  {
    id: 'pro_data_analytics_pipeline',
    domain: 'data_sql',
    domainLabel: 'Dane, SQL i Analityka',
    name: 'Data Integrity, SQLite Schema & Analytics Check',
    description:
      'Inspekcja baz danych i potoków danych: audyt tabel SQLite, weryfikacja zapytań i integralności, przegląd środowiska i zapisanie metryk danych.',
    rigorLevel: 'standard',
    estimatedDurationSec: 15,
    keywords: [
      'sql', 'sqlite', 'baza', 'database', 'dane', 'data', 'analytics', 'analityk', 'csv', 'json',
      'raport', 'report', 'schema', 'migracj', 'etl', 'pipeline', 'tabela', 'table', 'query',
    ],
    recommendedInputs: [
      { key: 'datasetFocus', label: 'Obszar danych / analizy', placeholder: 'np. Telemetria i koszty agentów', required: false },
    ],
    verificationGates: ['db_list', 'verify_security_static', 'verify_typecheck'],
    tags: ['data', 'sql', 'analytics', 'pro'],
    steps: [
      {
        id: 'db_inventory',
        title: 'Sprawdź zarejestrowane bazy danych SQLite',
        kind: 'mcp_tool',
        toolName: 'db_list',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'env_data_check',
        title: 'Zbierz stan przestrzeni roboczej i pamięci',
        kind: 'mcp_tool',
        toolName: 'env_overview',
        toolArgs: {},
        continueOnError: false,
      },
      {
        id: 'sql_security',
        title: 'Skan bezpieczeństwa zapytań i kodu danych',
        kind: 'mcp_tool',
        toolName: 'verify_security_static',
        toolArgs: {},
        continueOnError: true,
      },
    ],
  },
  {
    id: 'pro_web_research_intel',
    domain: 'web_research',
    domainLabel: 'Research Webowy i Ekstrakcja',
    name: 'Deep Web Research & Structured Intelligence Brief',
    description:
      'Profesjonalny research w prawdziwej przeglądarce Chromium: pobranie wyrenderowanego Markdown, linków i metadanych ze strony docelowej, korelacja z pamięcią i zapisanie notatki.',
    rigorLevel: 'standard',
    estimatedDurationSec: 20,
    keywords: [
      'research', 'zbadaj', 'sprawdz strone', 'scrape', 'ekstrakcj', 'extract', 'konkurencj',
      'rynek', 'market', 'dokumentacj', 'specyfikacj', 'analiza strony', 'crawl', 'markdown', 'web',
    ],
    recommendedInputs: [
      { key: 'sourceUrl', label: 'URL źródła do analizy', placeholder: 'https://example.com', required: true },
      { key: 'topic', label: 'Temat / pytanie badawcze', placeholder: 'np. Analiza dokumentacji MCP 2026', required: true },
    ],
    verificationGates: ['browser_open', 'memory_search'],
    tags: ['research', 'browser', 'intelligence', 'pro'],
    steps: [
      {
        id: 'fetch_page',
        title: 'Wyrenderuj stronę w Chromium i pobierz Markdown + linki',
        kind: 'mcp_tool',
        toolName: 'browser_open',
        toolArgs: { url: '{{inputs.sourceUrl}}', max_chars: 12000 },
        continueOnError: false,
      },
      {
        id: 'prior_knowledge',
        title: 'Przeszukaj istniejącą wiedzę w pamięci MCP',
        kind: 'mcp_tool',
        toolName: 'memory_search',
        toolArgs: { query: '{{inputs.topic}}', limit: 5 },
        continueOnError: true,
      },
      {
        id: 'store_brief',
        title: 'Zapisz ustrukturyzowany brief badawczy',
        kind: 'mcp_tool',
        toolName: 'memory_set',
        toolArgs: {
          key: 'research/latest-brief',
          value: 'Temat: {{inputs.topic}}\nŹródło: {{inputs.sourceUrl}}\n\n{{steps.fetch_page.output}}',
          tags: ['research', 'web'],
        },
        continueOnError: false,
      },
    ],
  },
  {
    id: 'pro_ai_eval_optimization',
    domain: 'ai_evals',
    domainLabel: 'AI, Prompty i Ewaluacje',
    name: 'AI Agent Prompt, Skill & Eval Optimization Loop',
    description:
      'Systematyczna optymalizacja jakości agentów AI: przegląd aktywnych skilli i zestawów ewaluacyjnych, analiza wydajności profilera oraz audyt kosztów i śladów.',
    rigorLevel: 'standard',
    estimatedDurationSec: 18,
    keywords: [
      'prompt', 'skill', 'eval', 'ewaluacj', 'benchmark', 'agent', 'llm', 'model', 'ai',
      'dojo', 'optymalizacj', 'halucynacj', 'grounding', 'tokeny', 'koszt', 'efektywnosc',
    ],
    recommendedInputs: [
      { key: 'focusArea', label: 'Obszar optymalizacji AI', placeholder: 'np. Redukcja halucynacji w narzędziach MCP', required: false },
    ],
    verificationGates: ['eval_suite_list', 'profiler_analyze', 'skill_list'],
    tags: ['ai', 'evals', 'optimization', 'skills', 'pro'],
    steps: [
      {
        id: 'list_skills',
        title: 'Inwentaryzacja aktywnych skilli agenta',
        kind: 'mcp_tool',
        toolName: 'skill_list',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'list_evals',
        title: 'Przegląd zarejestrowanych zestawów ewaluacyjnych',
        kind: 'mcp_tool',
        toolName: 'eval_suite_list',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'profiler_check',
        title: 'Analiza profilera wydajności i kosztów',
        kind: 'mcp_tool',
        toolName: 'profiler_analyze',
        toolArgs: {},
        continueOnError: true,
      },
    ],
  },
  {
    id: 'pro_architecture_docs',
    domain: 'architecture_docs',
    domainLabel: 'Architektura i Dokumentacja',
    name: 'Architecture Review & Grounded Documentation Workflow',
    description:
      'Przygotowanie i weryfikacja dokumentacji technicznej: inwentaryzacja środowiska i katalogu narzędzi, przegląd struktury zmian oraz zapisanie ugruntowanego szkicu.',
    rigorLevel: 'standard',
    estimatedDurationSec: 15,
    keywords: [
      'architektur', 'architecture', 'dokumentacj', 'docs', 'readme', 'adr', 'rfc', 'diagram',
      'spec', 'plan', 'projekt', 'struktura', 'przeglad kodu', 'code review', 'onboarding',
    ],
    recommendedInputs: [
      { key: 'docTopic', label: 'Temat dokumentacji / ADR', placeholder: 'np. Architektura MCP Browser Studio', required: true },
    ],
    verificationGates: ['env_overview', 'verify_diff_review', 'verify_typecheck'],
    tags: ['architecture', 'docs', 'review', 'pro'],
    steps: [
      {
        id: 'env_inventory',
        title: 'Inwentaryzacja modułów i narzędzi MCP',
        kind: 'mcp_tool',
        toolName: 'env_overview',
        toolArgs: {},
        continueOnError: false,
      },
      {
        id: 'code_map',
        title: 'Przegląd bieżącej struktury zmian Git',
        kind: 'mcp_tool',
        toolName: 'verify_diff_review',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'save_doc_note',
        title: 'Zapisz bazę dokumentacji w pamięci',
        kind: 'mcp_tool',
        toolName: 'memory_set',
        toolArgs: {
          key: 'docs/architecture-latest',
          value: 'Temat ADR/Docs: {{inputs.docTopic}}\n\nŚrodowisko:\n{{steps.env_inventory.output}}',
          tags: ['architecture', 'docs'],
        },
        continueOnError: false,
      },
    ],
  },
  {
    id: 'pro_incident_postmortem',
    domain: 'incident_response',
    domainLabel: 'Incydenty i Post-Mortem',
    name: 'Incident Response, Telemetry Capture & Post-Mortem',
    description:
      'Reakcja na incydent operacyjny: pobranie stanu środowiska i narzędzi, zebranie ostatnich śladów błędów, szybki skan bezpieczeństwa i utrwalenie osi czasu incydentu.',
    rigorLevel: 'critical',
    estimatedDurationSec: 20,
    keywords: [
      'incydent', 'incident', 'outage', 'awaria', 'alert', 'alarm', 'post-mortem', 'postmortem',
      'sla', 'downtime', 'krytyczn', 'critical', 'gpu', 'overload', 'przeciazeni', 'rollback',
    ],
    recommendedInputs: [
      { key: 'incidentTitle', label: 'Tytuł / ID incydentu', placeholder: 'np. INC-2026-042 Przeciążenie GPU', required: true },
    ],
    verificationGates: ['env_overview', 'trace_query', 'verify_security_static'],
    tags: ['incident', 'postmortem', 'ops', 'pro'],
    steps: [
      {
        id: 'health_snapshot',
        title: 'Pobierz migawkę zdrowia środowiska MCP',
        kind: 'mcp_tool',
        toolName: 'env_overview',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'error_traces',
        title: 'Zbierz ostatnie ślady wykonania do osi czasu',
        kind: 'mcp_tool',
        toolName: 'trace_query',
        toolArgs: { limit: 25 },
        continueOnError: true,
      },
      {
        id: 'sec_check',
        title: 'Szybka weryfikacja integralności bezpieczeństwa',
        kind: 'mcp_tool',
        toolName: 'verify_security_static',
        toolArgs: {},
        continueOnError: true,
      },
      {
        id: 'record_postmortem',
        title: 'Utrwal raport Post-Mortem w pamięci',
        kind: 'mcp_tool',
        toolName: 'memory_set',
        toolArgs: {
          key: 'incident/latest-postmortem',
          value: 'Incydent: {{inputs.incidentTitle}}\n\nŚlady:\n{{steps.error_traces.output}}',
          tags: ['incident', 'postmortem'],
        },
        continueOnError: false,
      },
    ],
  },
]

function normalizePolish(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
}

export function matchProfessionalWorkflows(
  taskDescription: string,
  options?: { domainFilter?: ProfessionalWorkflowDomain | 'all'; limit?: number },
): WorkflowMatchResult[] {
  const normTask = normalizePolish(taskDescription.trim())
  const tokens = normTask.split(/[^a-z0-9_-]+/).filter((t) => t.length >= 2)
  const limit = Math.max(1, Math.min(options?.limit ?? 4, PROFESSIONAL_WORKFLOW_CATALOG.length))

  const candidates =
    options?.domainFilter && options.domainFilter !== 'all'
      ? PROFESSIONAL_WORKFLOW_CATALOG.filter((w) => w.domain === options.domainFilter)
      : PROFESSIONAL_WORKFLOW_CATALOG

  const scored: WorkflowMatchResult[] = candidates.map((template) => {
    const matchedSignals: string[] = []
    let rawScore = 0

    for (const kw of template.keywords) {
      const nkw = normalizePolish(kw)
      if (!nkw) continue
      if (normTask.includes(nkw)) {
        rawScore += nkw.length >= 6 ? 18 : 12
        matchedSignals.push(kw)
      }
    }

    const metaHaystack = normalizePolish(`${template.name} ${template.description} ${template.domainLabel} ${template.tags.join(' ')}`)
    for (const tok of tokens) {
      if (tok.length >= 4 && metaHaystack.includes(tok) && !matchedSignals.includes(tok)) {
        rawScore += 6
      }
    }

    // URL heuristic boosts web_research / qa_e2e / frontend_ux / backend_api
    if (/https?:\/\//i.test(taskDescription)) {
      if (template.domain === 'qa_e2e' || template.domain === 'web_research' || template.domain === 'frontend_ux' || template.domain === 'backend_api') {
        rawScore += 10
        matchedSignals.push('url-detected')
      }
    }

    const score = Math.min(99, rawScore === 0 ? 15 : Math.min(99, 32 + rawScore))
    const confidence: WorkflowMatchResult['confidence'] =
      rawScore >= 24 ? 'high' : rawScore >= 10 ? 'medium' : 'baseline'

    const uniqueSignals = [...new Set(matchedSignals)].slice(0, 6)
    const rationale =
      uniqueSignals.length > 0
        ? `Dopasowano do dziedziny „${template.domainLabel}” na podstawie sygnałów: ${uniqueSignals.join(', ')}. Obejmuje bramki: ${template.verificationGates.join(', ')}.`
        : `Uniwersalny workflow bazowy dla dziedziny „${template.domainLabel}” z bramkami: ${template.verificationGates.join(', ')}.`

    return {
      template,
      score,
      confidence,
      matchedSignals: uniqueSignals,
      rationale,
    }
  })

  return scored
    .sort((a, b) => b.score - a.score || a.template.name.localeCompare(b.template.name))
    .slice(0, limit)
}
