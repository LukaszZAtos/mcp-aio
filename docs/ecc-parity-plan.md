# ECC → MCP-AIO: plan przeniesienia funkcji (research 2026-12-23)

Źródło researchu: klon `https://github.com/affaan-m/ECC` @ `main` (MIT, 2.2.3) —
`skills/` (329 skilli, każdy `SKILL.md` z YAML frontmatter + opcjonalne `references/`, `scripts/`),
`agents/` (72 pliki, frontmatter `name/description/tools/model`), `commands/` (99 plików,
`description` + `argument-hint`, interpolacja `$ARGUMENTS`), `hooks/` (31 wpisów / 8 zdarzeń,
implementacje w `scripts/hooks/`, kontrakt: JSON na stdin → `{"decision":"block"}` na stdout,
fail-open), `mcp-configs/mcp-servers.json` (38 serwerów, każdy z `description`),
`manifests/context-packs/skill-triggers@1.json` (329 skilli, 43 z triggerami),
`lib/skill-evolution/{versioning,provenance,health}.js`, `lib/eval-harness/` (gate, capsule,
receipt, replay), `schemas/memory.schema.json` (memory vault: `kind`, `scope`, `trust`).

Licencja MIT, ale ten plan **nie kopiuje** plików ECC: przenosimy mechanizmy (kontrakty,
kształty danych, zasady), implementację piszemy w konwencjach MCP-AIO.

## 1. Co MCP-AIO już ma (żeby nie budować drugi raz)

Sprawdzone w `console/agent-env-mcp-server/src` (to jest kanoniczne drzewo; katalog
`agent-env-mcp-server/` w rootcie repo to starsza kopia):

| Obszar | Stan | Gdzie |
| --- | --- | --- |
| Warsztat skilli (create/list/read/delete, frontmatter, provenance `source`/`source_url`, locki) | JEST | `store/skills.ts`, `tools/skills.ts` |
| Import skilli z repo/URL (browse, import, sync, tool_search) | JEST | `tools/sources.ts`, `sources/{catalog,import}.ts` |
| Manifest + sha256 skilli i resources (SEP-2640) | JEST | `lib/skills-extension.ts`, `console/tests/skills-extension.test.ts` |
| Pamięć (JSON + indeks SQLite/FTS, autor, sesja, tagi) | JEST, ale bez typów | `store/memory.ts`, `store/memory-index.ts`, `tools/memory.ts` |
| Bramka polityk i Context Guard na każdym `registerTool` | JEST | `runtime.ts` |
| Dojo/agenci, ewaluacje, snapshoty Ed25519, budżety | JEST | `src/server/*`, `store/*` |

## 2. Czego MCP-AIO nie ma, a ECC ma (luki)

1. **Typowana pamięć (memory vault)**: ECC zapisuje notatki z `kind`
   (`context|decision|fact|handoff|lesson|note|preference|runbook`), `scope`
   (`project|team|user`) i `trust` (`unreviewed|reviewed`); MCP-AIO ma tylko `key/value/tags`.
   Skutek braku: agent nie odróżni decyzji od szumu, nie ma czego „oznaczyć jako sprawdzone”,
   a handoff między sesjami nie da się odfiltrować od notatek roboczych.
2. **Hooki jako middleware MCP**: ECC ma deklaratywny graf hooków z kontraktem
   `pre_tool_call` (blokada) / `post_tool_call` (obserwacja, fail-open). MCP-AIO ma bramkę
   polityk, ale bez rejestru reguł per zdarzenie i bez pokwitowania decyzji.
3. **Pokwitowania ewaluacji (eval receipt/replay)**: ECC zapisuje wynik ewaluacji jako
   podpisany artefakt z możliwością odtworzenia. MCP-AIO mierzy skuteczność w Dojo, ale nie
   wydaje artefaktu, który inny agent może zweryfikować bez zaufania.
4. **Rejestr triggerów skilli**: ECC ma `skill-triggers@1.json` (kiedy skill się odpala).
   MCP-AIO ma `skill_semantic_search`, czyli trafność semantyczną, ale nie deterministyczne
   „ten skill obowiązuje przy zadaniu typu X”.

## 3. Plan wdrożenia (fazy, każda = osobny PR, każda z testem)

### Faza 1 — MEMORY-VAULT-TYPES-1 (najmniejsza, największa wartość)
- `store/memory.ts`: `MemoryRecord` + `kind`/`scope`/`trust` (zawsze obecne, normalizacja
  fail-closed: nieznana wartość → `note`/`team`/`unreviewed`), `MemoryWriteContext` +
  `kind?/scope?/trust?`, filtry w `listPage`/`search` (po `kind`, `scope`, `trust`).
- `store/memory-index.ts`: migracja `ALTER TABLE memory_records ADD COLUMN kind/scope/trust`
  (idempotentna, indeks jest pochodny — przebudowa z JSON jest bezpiecznikiem) + kolumny
  w `insRecord`/`updRecord` + filtr w `page()`.
- `tools/memory.ts`: `memory_set` przyjmuje `kind`/`scope`/`trust` (z.enum), `memory_search`
  i `memory_list` filtrują po `kind`, wyniki zwracają typy; `outputSchemaFor` aktualizowane
  razem ze schematem (inaczej `tool-descriptions-scan` zgłosi rozjazd).
- Test: nowy blok w `console/tests/self-improvement.test.ts` (styl istniejących suit):
  zapis z typem → filtr zwraca tylko ten typ; rekord bez typów (stary plik) czyta się jako
  `note/team/unreviewed`; nieznana wartość odrzucona przez schemat; `trust: reviewed`
  przeżywa restart (odczyt z dysku).
- Ryzyko: średnie (migracja indeksu) → łagodzone tym, że indeks jest pochodny, a brak
  kolumn w starej bazie kończy się `disableIndex()` i odczytem z JSON.

### Faza 2 — HOOKS-ON-ARGS-1 (częściowo zrobione)
Bramka polityk już istniała (`PolicyStore.evaluateRulesPure`, `matchCondition`, audyt + approvals),
więc druga bramka dla hooków byłaby regresją. Rozszerzamy istniejącą.

Zrobione (PR `feat/vibe/policy-hooks-arg-pattern`):
- `argPattern` w `ToolPolicyRule`: reguła testowana na kanonicznym JSON argumentów
  (`argsSignature`, klucze sortowane rekurencyjnie — kolejność kluczy nie zmienia werdyktu),
  wzorzec niepasujący przepuszcza do następnej reguły, niepoprawne wyrażenie **nigdy** nie pasuje.
- Walidacja przy zapisie (`validateArgPattern`: kompilacja, długość ≤ 400, brak pustego wzorca),
  żeby zepsuta reguła nie leżała w liście jako „uzbrojona”.
- `policy_simulate` przenosi `argPattern` do reguł hipotetycznych (wcześniej gubił to pole
  w normalizacji draftu i podglądał inną regułę, niż zostałaby zapisana).
- Test `console/tests/policy-hooks-arg-pattern.test.ts` (9 sprawdzeń).

Zrobione w drugim PR (`feat/vibe/policy-authoring`):
- `policy_upsert` / `policy_delete`: regułę można zapisać z sesji agenta, bez ręcznej edycji
  `.agent-env/policies.json` (wcześniej bramka zostawała na domyślnych `pol_*`, bo nie było
  czym jej skonfigurować). `destructiveHint: true` na delete.
- Zabezpieczenie bezpieczeństwa: agent może regułę wbudowaną **zaostrzyć**, ale nie rozluźnić
  (`upsertAgentRule` + `isWeakening`); usunięcie reguły wbudowanej jest odrzucane. Admin HTTP
  API zostaje przy `upsertRule`, bo operator rozluźniający regułę świadomie to decyzja, nie
  wypadek (i łapie to potem audytor compliance).
- Test `console/tests/policy-authoring.test.ts` (9 sprawdzeń: idempotencja, kolejność przed
  catch-all, trwałość po restarcie, odrzucony zapis nie zmienia stanu).

Zostało:
- Post-observacje: `post` → wpis do audytu z pokwitowaniem sha256 wywołania, żeby „obserwuj”
  było osobnym trybem od „blokuj”, a nie tylko `allow` z opisu.
- Audyt zapisu reguły (`policy_upsert`/`policy_delete` nie zostawiają jeszcze wpisu w audycie).
- Reguły operatorskie wchodzą **za** reguły wbudowane, więc nie rozluźnią `fs_delete`; jeśli
  kiedyś będzie potrzebne wyjątki od wbudowanych, to świadomy priorytet, nie kolejność listy.

### Faza 3 — EVAL-RECEIPT-1
- `lib/eval-receipt.ts`: podpisany (Ed25519, istniejący `SnapshotStore`) artefakt
  `{runId, skillVersion, assertions, passRate, digest}`, weryfikowalny bez zaufania.
- Trasa `POST /api/evaluations/:runId/receipt` + narzędzie `evaluation_receipt_get`.
- Test: pokwitowanie weryfikuje się po restarcie; zmieniony plik = `digest mismatch`.

### Faza 4 — SKILL-TRIGGERS-1 (zrobione: `skill_resolve`)
- `triggers:` w frontmatter `SKILL.md` (alias `when:` zgodny z ECC), normalizowane przy zapisie:
  lowercase, deduplikacja, ≤20 fraz, ≤80 znaków. `skill_create` przyjmuje `triggers`.
- `lib/skill-resolve.ts`: czysty, deterministyczny matcher — trigger (5 pkt) > nazwa (3) >
  słowo z opisu (1), granice słów (`git` nie łapie `digital`), stopwords, składanie diakrytyków
  do ASCII (ta sama polska fraza z ogonkami i bez trafia w jeden token).
- `skill_resolve(task, limit?, minScore?)`: zwraca trafienia z **powodami** każdego punktu,
  próg w odpowiedzi i `hint` na `skill_semantic_search`, gdy nic nie trafiło. Zero modelu,
  zero losowości — ten sam task daje tę samą odpowiedź po restarcie.
- `skill_resolve` jest w profilu `skills` (poza `coding`, żeby cap 40 narzędzi Cursora trzymał;
  tam zostaje `skill_semantic_search`).
- Test `console/tests/skill-triggers.test.ts` (9 sprawdzeń).

Zostało:
- UI/panel do podpowiadania triggerów przy edycji skilla (dziś tylko API).
- Zasilenie istniejących skilli triggerami (backfill) — wymaga decyzji per skill, nie automatu.

### Faza 5 — MCP-SERVER-CATALOG-1
- Katalog presetów serwerów MCP (kształt z `mcp-configs/mcp-servers.json`: `command/args/env/
  type/url/description`) jako **dane**, nie konfiguracja: `lib/mcp-catalog.ts` +
  `catalog_mcp_servers(query)` i `bridge_install_from_catalog(presetId, env?)`.
- Sekrety wyłącznie przez istniejący `SecretStore`; w katalogu tylko placeholdery.
- Test: instalacja presetu bez sekretów = czytelny błąd, nie wpis z pustym tokenem.

## 4. Kolejność i zależności

Faza 1 nie zależy od niczego (start). Faza 2 korzysta z audytu istniejącego w `runtime.ts`.
Faza 3 korzysta z `SnapshotStore`. Faza 4 zależy od fazy 2 (hook może wymuszać wczytanie
skilla). Faza 5 jest niezależna, ale największa — dopiero po 1–3.

## 5. Zasady wspólne

- Zero kopiowania plików ECC: przenosimy kontrakty, teksty piszemy od nowa (repo jest MIT,
  ale jednolita licencja projektu i tak wymaga własnej implementacji).
- Każde nowe narzędzie: wpis w `TOOL_GROUPS` (`tools/env.ts`), Zod `inputSchema`,
  `annotations`, `outputSchemaFor`, wynik przez `okJson`/`fail`, ścieżki przez `lib/fsx.ts`,
  zero shella, sekrety przez `sendRedactedJson`.
- Każda faza domyka się zielonym `npx tsc -p agent-env-mcp-server/tsconfig.json --noEmit`
  oraz testem w `console/tests/` uruchamianym `npx tsx tests/<plik>.test.ts`.
