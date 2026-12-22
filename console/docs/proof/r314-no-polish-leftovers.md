# R314 — no Polish labels left when English is selected

## Summary

- Found **5 places** where Polish labels could appear in English-facing output
  or shipped catalog data. All 5 are fixed.
- `capability_lookup` now returns `statusLabel` in the request language
  (`?lang=` then `Accept-Language`, English default) in all six languages:
  EN `full/partial/none`, PL `pełne/częściowe/brak`, DE
  `vollständig/teilweise/keine`, ES `completo/parcial/ninguno`, FR
  `complet/partiel/aucun`, UK `повне/часткове/немає`.
- The labels reuse the existing six-language status map in
  `console/agent-env-mcp-server/src/lib/product-i18n.ts`; there is no second
  copy of the strings.
- Added a leak-scan regression in `console/tests/capabilities.test.ts`
  (same 88-suite chain). It scans `capability_lookup` outputs for English and
  the other non-Polish languages, generated `capability-map.md`, the shipped
  `tools-snapshot.json` catalog and non-Polish status labels for Polish-only
  diacritics and common Polish function words. It skips the echoed `query`
  input field.
- Audited package names/descriptions, playbooks, titles and hints: the 67
  product translation entries in `product-i18n.ts` have 0 Polish-only
  diacritics in the non-Polish columns; playbooks and tool titles/descriptions
  in `playbooks.ts`, `messages.ts`, `tool-surface.ts` and `tool-search.ts` are
  English only; Polish keywords/regex/transliteration tables are query-matching
  data and never returned. All console server error strings are mapped in
  `console/src/server/error-sources.json` for non-Polish responses.
- Counts unchanged: **392 tools / 52 groups / 7 profiles / 88 suites**, version
  `0.1.72`. No tool names, order, groups, workflows or site changes.
- Proof: `console/docs/proof/r314-no-polish-leftovers.md` (`git add -f`).

## Leaks found and fixed (file and line before the change)

| # | Place | Polish text found | Status |
| --- | --- | --- | --- |
| 1 | `console/agent-env-mcp-server/src/lib/capabilities.ts:9,623-627,759` | `STATUS_LABELS` hardcoded `pełne`, `częściowe`, `brak` for every `statusLabel` | Fixed: reuses `CAPABILITY_STATUS_LABELS` from `product-i18n.ts`; `lookupCapabilities(query, limit, lang='en')` selects by request language |
| 2 | `console/agent-env-mcp-server/src/tools/discovery.ts:16` | output schema `statusLabel: z.enum(['pełne','częściowe','brak'])` exposed Polish in every `tools/list` profile | Fixed: `statusLabel: z.string().min(1).describe('label')`; the handler calls `lookupCapabilities(..., currentRequestLang())` |
| 3 | `console/agent-env-mcp-server/src/lib/capabilities.ts:835` and generated `console/docs/capability-map.md:7` | “returns the same categories with Polish status labels: pełne, częściowe, brak” | Fixed and regenerated with `npm run capability-map -- --write`; facts unchanged |
| 4 | `console/docs/proof-agent-ux/tools-snapshot.json:498-500,7031-7033,16966-16968,31449-31451,50696-50698` | shipped catalog copied Polish schema values in five profile copies | Fixed by refreshing snapshot with `npx tsx scripts/agent-ux-snapshot.mts --write`; catalog now has no Polish diacritics or words |
| 5 | `console/README.md:157` | documented `statusLabel` as `pełne, częściowe, brak` | Fixed: documents `status`, localized `statusLabel` and English default |

Also updated the old contract assertions in
`console/tests/capabilities.test.ts:236,250` (they expected Polish by default)
to expect English by default and added Polish, other-language, request-language
and leak-scan checks.

## Language path

- `console/server.ts:2224-2228` resolves the MCP request language with
  `resolveMcpLang(req.query.lang, req.header('accept-language'))`.
- `console/src/server/i18n-server.ts:54` `resolveMcpLang` reads `?lang=`, then
  `Accept-Language` (pl/en/de/es/uk/fr) and defaults to **English**.
- `console/agent-env-mcp-server/src/lib/request-lang.ts` stores the language in
  `AsyncLocalStorage` per request; `runtime.ts` `runWithMcpRequestState` sets it
  and `console/agent-env-mcp-server/src/tools/discovery.ts` reads it. Direct/stdio calls default to English.

## Before: `capability_lookup` (no language support; Polish labels in EN and PL)

Request: `lookupCapabilities('Czy potrafisz odczytać PDF i zamienić go na Markdown?', 1)`

```json
{
  "query": "Czy potrafisz odczytać PDF i zamienić go na Markdown?",
  "count": 1,
  "matches": [
    {
      "id": "document-conversion",
      "category": "Document conversion to Markdown",
      "status": "partial",
      "statusLabel": "częściowe",
      "score": 46,
      "tools": [
        {
          "name": "doc_to_markdown",
          "profiles": [
            "orchestrator",
            "full"
          ]
        }
      ],
      "profiles": [
        "orchestrator",
        "full"
      ],
      "limitation": "Extracts selectable text only; scanned PDFs and images need OCR, and legacy .doc, .xls and .ppt files are not supported.",
      "missing": "OCR for scanned PDFs and images, plus legacy binary Office formats .doc, .xls and .ppt.",
      "nearestAlternative": {
        "categoryId": "files-workspace",
        "category": "Files and source navigation",
        "tools": [
          "fs_read"
        ],
        "note": "Use fs_read for plain text and source files, or convert a PDF/DOCX/XLSX/PPTX that contains selectable text."
      },
      "group": "files"
    }
  ],
  "hint": null
}
```

## After: `capability_lookup` in EN

Request: `lookupCapabilities('Czy potrafisz odczytać PDF i zamienić go na Markdown?', 1, 'en')`
(also the default)

```json
{
  "query": "Czy potrafisz odczytać PDF i zamienić go na Markdown?",
  "count": 1,
  "matches": [
    {
      "id": "document-conversion",
      "category": "Document conversion to Markdown",
      "status": "partial",
      "statusLabel": "partial",
      "score": 46,
      "tools": [
        {
          "name": "doc_to_markdown",
          "profiles": [
            "orchestrator",
            "full"
          ]
        }
      ],
      "profiles": [
        "orchestrator",
        "full"
      ],
      "limitation": "Extracts selectable text only; scanned PDFs and images need OCR, and legacy .doc, .xls and .ppt files are not supported.",
      "missing": "OCR for scanned PDFs and images, plus legacy binary Office formats .doc, .xls and .ppt.",
      "nearestAlternative": {
        "categoryId": "files-workspace",
        "category": "Files and source navigation",
        "tools": [
          "fs_read"
        ],
        "note": "Use fs_read for plain text and source files, or convert a PDF/DOCX/XLSX/PPTX that contains selectable text."
      },
      "group": "files"
    }
  ],
  "hint": null
}
```

## After: `capability_lookup` in PL

Request: `lookupCapabilities('Czy potrafisz odczytać PDF i zamienić go na Markdown?', 1, 'pl')`

```json
{
  "query": "Czy potrafisz odczytać PDF i zamienić go na Markdown?",
  "count": 1,
  "matches": [
    {
      "id": "document-conversion",
      "category": "Document conversion to Markdown",
      "status": "partial",
      "statusLabel": "częściowe",
      "score": 46,
      "tools": [
        {
          "name": "doc_to_markdown",
          "profiles": [
            "orchestrator",
            "full"
          ]
        }
      ],
      "profiles": [
        "orchestrator",
        "full"
      ],
      "limitation": "Extracts selectable text only; scanned PDFs and images need OCR, and legacy .doc, .xls and .ppt files are not supported.",
      "missing": "OCR for scanned PDFs and images, plus legacy binary Office formats .doc, .xls and .ppt.",
      "nearestAlternative": {
        "categoryId": "files-workspace",
        "category": "Files and source navigation",
        "tools": [
          "fs_read"
        ],
        "note": "Use fs_read for plain text and source files, or convert a PDF/DOCX/XLSX/PPTX that contains selectable text."
      },
      "group": "files"
    }
  ],
  "hint": null
}
```

## HTTP proof (real `/mcp` transport with request language)

Ran a fresh in-process console app on a temporary home and called
`tools/call` `capability_lookup` with `query: "PDF to Markdown"` over modern
`/mcp`:

| Request header | HTTP | `status` | `statusLabel` |
| --- | --- | --- | --- |
| no `Accept-Language` (default) | 200 | `partial` | `partial` |
| `Accept-Language: en-GB` | 200 | `partial` | `partial` |
| `Accept-Language: pl-PL` | 200 | `partial` | `częściowe` |

## Decision needed from Lukasz

- `discovery.ts` had to stop declaring `statusLabel` as the Polish enum so the
  shipped `tools/list` catalog no longer carries Polish. Changing that output
  schema changes `tools/list` bytes and the per-profile snapshot hashes (and
  `toolsDigest`): e.g. `minimal 57d32b57… → 9d57b7db…`, `full 810e7349… →
  ecdbaed0…`. Per the instruction, `console/scripts/context-cost-prefix-hashes.json`
  and documented token totals were **not** updated; `context-cost-check.mts --live`
  will report hash drift until those hashes are refreshed on purpose at the
  release cut. Decision: accept and refresh the prefix hashes (and token tables)
  at the next release, or keep the old Polish schema contract.

## Gates

Run from `console/` unless noted:

- `npm run lint` — exit 0
- `npx tsx tests/capabilities.test.ts` — PASS (R314 leak scan included)
- `npm test` — exit 0 (all suites, including R314 capabilities scan)
- `npm run capability-map` — fresh (map regenerated)
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0 (facts match 0.1.72, 392 tools / 52 groups / 88 suites / 7 profiles)
- `npm run security:scan` — exit 0 (`high=0 medium=90 files=326 packages=394`, surfacePin=match)

## R320: prefix hash and token table refresh (accepted)

Lukasz accepted the localization change. The recorded prefix hashes and all
dependent token and cost tables were regenerated from the current tree, without
hand-editing a hash or retuning a profile.

Commands used:
- `cd console && npx tsx scripts/context-cost-check.mts --live --write-hashes`
- `cd console && npm run eval:task-cost`
- `MCP_AIO_DIR=. node scripts/check-facts.mjs --write`

| Profile | Old bytes | New bytes | Byte delta | Old tokens | New tokens | Token delta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| gateway | 9,030 | 9,030 | 0 | 2,533 | 2,533 | 0 |
| minimal | 40,458 | 40,455 | -3 | 11,485 | 11,476 | -9 |
| coding | 72,201 | 72,201 | 0 | 20,601 | 20,601 | 0 |
| orchestrator | 115,479 | 115,476 | -3 | 32,544 | 32,535 | -9 |
| research | 315,053 | 315,050 | -3 | 89,267 | 89,258 | -9 |
| ops | 399,562 | 399,559 | -3 | 113,448 | 113,439 | -9 |
| full | 669,625 | 669,622 | -3 | 190,610 | 190,601 | -9 |

The gateway and coding prefixes did not change. Minimal, orchestrator,
research, ops and full each lost 3 bytes and 9 r50k tokens because the Polish
`statusLabel` enum was replaced by a shorter non-empty string schema. The
gateway and full snapshot-style estimates stay at 1,861 and 137,109, so the
48-query tool-discovery ratio and thresholds stay unchanged. The refreshed
R14/R15 task-cost run and the recomputed USD figures are in
`console/docs/context-cost-model.md` and
`console/docs/proof-agent-ux/tasks.md`. The seven profile hashes in
`console/scripts/context-cost-prefix-hashes.json` match the current tree.
