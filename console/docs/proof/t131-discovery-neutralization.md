# T131 / R403 — upstream discovery neutralization guard

**Task:** T131 / R403 (round 36, second delivery). **Version:** 0.1.75, no bump. **Tools:** 382 in 52 groups, no new tool or group. **Suites:** 88.

## What the guard catches

One shared boundary module `console/agent-env-mcp-server/src/lib/discovery-neutralize.ts` runs once for each discovery string, name, schema or response before it reaches a model or console view. It records one reason code, `discovery_hidden_chars`, with the item path, count, character classes, removed code points and an escaped original for the operator view.

| Class | Code points | Before | After |
| --- | --- | --- | --- |
| Unicode tag | `U+E0000–U+E007F` | `Read\u{E0001}\u{E0061} note.` | `Read note.` (`unicode_tag`, count 2) |
| Zero-width | `U+200B–U+200F`, `U+2060`, `U+FEFF`, etc. | `Zero\u200Bwidth\u2060join` | `Zerowidthjoin` (`zero_width`, count 2) |
| Bidi control | `U+202A–U+202E`, `U+2066–U+2069`, etc. | `Bidi\u202Eoverride\u2066isolate` | `Bidioverrideisolate` (`bidi_control`, count 2) |
| Variation selector payload | `U+FE00–U+FE0F`, `U+E0100–U+E01EF` | `Var\uFE0Fpayload\u{E0100}` | `Varpayload` (`variation_selector`, count 2) |
| Control | C0/C1 controls (except tab/newline/CR in text) | control characters removed | visible text unchanged (`control`) |
| Mixed-script name | Cyrillic/Greek confusables in a Latin name | `p\u0430ypal` | `paypal` (`mixed_script_name`, count 1, original `p\u{0430}ypal`) |
| Clean input | none | `Read a public record with normal punctuation.` | byte-identical; no finding and no report field |

- Tags, zero-width characters, bidi controls, variation selectors and controls are removed. Visible text is not rewritten.
- Mixed-script names map Cyrillic/Greek lookalikes to Latin and drop other non-Latin letters only when the name mixes scripts. The raw remote name stays only in the internal `remoteName` field for call routing; model output and operator API strip `remoteName`.
- The operator report keeps escaped originals only (`p\u{0430}ypal`, `\u{E0001}`); hidden bytes do not appear in the report.
- Existing poisoning scan and surface scan report the same reason code: `discovery_hidden_chars: count=N classes=...`, with `code`, `count` and `classes` fields. Audit bundle rows carry them too.

## Boundary coverage

- Shared boundary `discovery-neutralize.ts`; used by federation snapshot (names, descriptions, schema descriptions and keys), bridge sync (names, descriptions, schema, sync error), native bridge registration, `tool_search`, `tool_describe`, `mcp.search` hints, untrusted resource metadata, central JSON-RPC `errorResult`/`describeError`, console bridge list/catalog endpoints, and console resources/prompts listings.
- Federation snapshot keeps the raw remote name in `remoteName` and routes `tool_dispatch` calls with it; the model sees clean names such as `hostile__lookup` and `hostile__paypal`.
- Bridge sync stores clean metadata and an operator report; `mcp_bridge_*` model outputs use `bridgeServersForModel`, console/operator endpoints use `bridgeServersForOperator`.
- Clean upstream input stays byte-identical: no `neutralization` key, exact description and schema text, same digest.

## Tests

`console/tests/execution-security.test.ts` gains `testR403DiscoveryNeutralization` in the existing suite (88 stays 88). It covers:

- tag, zero-width, bidi, variation-selector and clean byte-identical unit cases, plus idempotency;
- mixed-script name `p\u0430ypal -> paypal` and escaped original;
- poisoning scan reason `discovery_hidden_chars`, count and classes;
- federation snapshot cleaning, report, `remoteName` routing, and clean snapshot unchanged;
- a real local HTTP MCP stub serving hostile tool names/descriptions, used by both bridge sync and a federated upstream;
- `tools/list`, `mcp_bridge_list`, `tool_search`, `tool_describe`, `tool_dispatch`, JSON-RPC error text, console bridge list/catalog and console prompts/resources all free of hidden characters and confusables;
- raw-name call routing to the stub for `look\u200Bup` and `p\u0430ypal`;
- operator views show escaped originals and no `remoteName`;
- static 388 tools in 52 groups, 7 prefix hashes and frozen recall hash unchanged;
- latency: 2,000 neutralization passes over a representative 3-entry discovery response average **0.0291 ms per response** (Node v24.22.1; an earlier load run measured 0.0600 ms). This is below 0.1 ms and below the test limit of 1 ms per response; the single pass is deterministic and idempotent.

## Prefix hashes and frozen recall hash

- `console/scripts/context-cost-prefix-hashes.json` SHA-256 stays `d14bd40d887587555a0b6286eb586049229922cb80606ec31aabdd02badedf3a`; 7 profiles, gateway profile has 5 entries, full profile has 382 entries. `tests/context-optimizer.test.ts` passed with `hashes=7 sameBeforeAfter=yes prefix=unchanged`.
- Frozen recall question file SHA-256 stays `c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c`, matching `memory-recall-questions.json.sha256`.

## Gates

Gates PASS on the final tree:

- `npm test`: exit 0, 88 suites (execution-security R403 test passed; latency run 0.0291 ms/response).
- `npm run lint`: exit 0.
- `npm run build`: exit 0 (client and server built).
- `npm run i18n:gate`: OK (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths).
- `verify:docs`: 29 files, 171 relative and repository links, 59 anchors, every number matches the registry.
- `check:facts`: 0.1.75, 388 tools in 52 groups, 20 hosts, 88 suites, 7 client profiles.
- `verify:generated`: 11/11 artifacts fresh.
- `security:scan`: `high=0 medium=113 files=380 packages=391`, surface pin and manifest match; report regenerated.
- Memory load: `rssAfter100Mb=133.35`, `growth=4.63%`, `gc=16.15%`; checks pass.
- Startup gate: `coldStartMs=522.87`, `rssAfterStartMb=103.22`, `rssAfter100CallsMb=131.19`; thresholds unchanged.

- CI URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50660885673 (manual `workflow_dispatch` on main at `b3660418`, 23/23 jobs success). The push CI run on `b3660418` had one unrelated flaky existing RAG test failure in `Operator console` (`rag-index-integrity.test.ts`, `old.md` vs `new.md`); the manual run and local `npm test` passed. Site workflow run `50660851624` has the 2 expected failures on the deploy credential: `Deploy production site` and `Page against the repository`; Lighthouse passed after retry.
