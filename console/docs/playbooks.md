# Playbooki agenta (MCP-AIO)

Playbook to gotowe makro-prompt dla częstego zadania. Agent dostaje na starcie
tylko krótką listę tytułów (progressive disclosure), a pełną treść czyta na
żądanie. Dzięki temu instrukcje startowe nie puchną, a agent wie, jak po kolei
wywołać narzędzia.

## Gdzie są dane i jak je odczytać

- Źródło: `console/agent-env-mcp-server/src/lib/playbooks.ts` — eksportuje
  `PLAYBOOKS`, `PLAYBOOK_IDS`, `PLAYBOOK_TITLES_LINE`, `playbooksIndex` i
  `playbookMarkdown`.
- Instrukcje startowe (`server/discover` i `initialize`): `MANUAL_SUMMARY` w
  `manual.ts` zawiera linię `PLAYBOOK_TITLES_LINE` z listą `id = tytuł` oraz
  wskazanie zasobu `agentenv://playbooks/<id>`.
- Indeks zasobu: `agentenv://playbooks` (JSON: `id`, `title`, `whenToUse`,
  `goal`, liczba kroków, nazwy narzędzi, URI).
- Pełna treść: `agentenv://playbooks/<id>` (Markdown: kiedy użyć, cel, kroki z
  narzędziami w kolejności, definicja gotowości, pułapki, wskazówka, czego
  użyć zamiast czego).
- Manual: `MANUAL` (zasób `agentenv://manual`) ma sekcję „Playbooks (start here
  for common tasks)” z listą identyfikatorów i sposobem odczytu.
- Każdy krok ma 3–8 kroków i wymienia wyłącznie nazwy narzędzi, które istnieją
  w bieżącej powierzchni serwera (`TOOL_GROUPS` w `console/agent-env-mcp-server/src/tools/env.ts`). Pilnuje tego
  test `tests/playbooks.test.ts`.

## Lista playbooków

| Id | Nazwa zadania (PL) | Tytuł w kodzie | Cel | Główne narzędzia |
| :--- | :--- | :--- | :--- | :--- |
| `first-run` | Pierwsze uruchomienie | First run | Poznać środowisko i zapisać plan bez czytania dużych plików | `env_overview`, `env_check`, `fs_list`, `knowledge_context`, `task_add`, `memory_set`, `handover_save` |
| `fix-test` | Napraw test | Fix a failing test | Znaleźć przyczynę błędu i dowieść zielonym przebiegiem | `test_detect`, `test_run`, `test_failures`, `fs_grep`, `fs_read`, `fs_edit`, `test_rerun_failed`, `handover_save` |
| `research-rag` | Research z RAG | Research with RAG | Odpowiedzieć z cytowaniami i sprawdzić treść zewnętrzną | `rag_collections`, `rag_index_workspace`, `rag_search`, `fs_read`, `web_fetch`, `mcp_booster_scan_injection`, `memory_set` |
| `deploy` | Deploy | Deploy | Wdrożyć sprawdzony commit i potwierdzić wersję live | `deploy_plan`, `git_status`, `git_diff`, `deploy_run`, `deploy_status` |
| `triage-pr-issue` | Triage PR/issue | Triage PR/issue | Ustalić stan PR, czerwone sprawdzenia i następny krok | `git_status`, `git_diff`, `pr_prepare`, `pr_status`, `pr_checks`, `test_run`, `task_add` |
| `security-owasp` | Audyt bezpieczeństwa/OWASP | Security / OWASP audit | Zebrać dowody ryzyk, sprawdzić polityki i zapisać raport | `policy_status`, `sandbox_policy`, `secret_list`, `fs_grep`, `mcp_booster_scan_injection`, `audit_bundle`, `audit_verify`, `memory_set` |

Treść playbooków w kodzie jest po angielsku, bo test konsoli pilnuje, że w
plikach serwera nie ma polskiej prozy (`agent-env-mcp-server/src`).

## Zasady progressive disclosure

1. Instrukcje startowe niosą tylko listę `id = tytuł` i jedno zdanie, jak
   odczytać playbook. Pełna treść nigdy nie trafia do `MANUAL_SUMMARY`.
2. Zasób `agentenv://manual` ma krótką sekcję z opisem jednym zdaniem na
   playbook i nie zawiera pełnych kroków.
3. Pełny tekst jest w `agentenv://playbooks/<id>`. Agent czyta tylko ten
   playbook, którego potrzebuje.
4. Test `tests/playbooks.test.ts` sprawdza rozmiar instrukcji (tokeny przed i
   po), obecność tytułów, istnienie każdego wspomnianego narzędzia oraz odczyt
   indeksu i treści przez prawdziwego klienta MCP.

## Jak dodać playbook

1. Dodaj wpis do `PLAYBOOKS` w `playbooks.ts`: `id`, `title`, `whenToUse`,
   `goal`, 3–8 kroków (każdy z `tools`), `done`, `pitfalls`, `tip`,
   `useInstead`.
2. Użyj wyłącznie nazw narzędzi z `TOOL_GROUPS`. Test wskaże nieznane
   identyfikatory.
3. Uruchom `npx tsc --noEmit` i `npm test` w `console/` oraz
   `npm run verify:docs` w `agent-env-mcp-server/`.

Zobacz też [README konsoli](../README.md#12-agent-playbooks) i
[dokumentację operatora](operator-runbook.md).
