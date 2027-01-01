# Context pack in a hard token limit (R592)

R592 builds one deterministic context pack for an agent from local prompt
history, handovers and traces. The pack always stays inside one hard token
limit, shows the token counter before anything is sent, and records why each
section or item was clipped.

> R598 update: section priority is now adaptive, not fixed. The 900-token section budget is split across non-empty sources with minimum shares (20% handovers, 24% prompts, 24% traces), empty sources return their share, one item is capped at 50% of the hard limit, and the remainder is split by query overlap, available data and importance. Section priority is sorted by allocated budget; token counts use `gpt-tokenizer` `r50k_base` and match its count to the token. Hard limit 900 and `POST /api/context-packs/build` are unchanged; see `console/docs/proof/R598-token-savings.md`.


> R600 update: the same deterministic builder is exposed as MCP tool `context_pack_build` in the `optimization_advice` group (args: required `task`, optional `tokenBudget` 200–4000, optional `sources` array including `[]`, optional `projectId` and `period`). It returns the package, hash, metrics, sections, clipped items and `settlement`: per source `allocatedTokens` (section budget), `usedTokens` and `returnedTokens = max(0, allocated - used)`, plus totals (`limitTokens`, `sourceAllocatedTokens`, `headerTokens`, `unallocatedTokens`, `usedTokens`, `returnedTokens`). Without `sources` it uses `buildContextPackFromStores` with the same inputs as `POST /api/context-packs/build` (unchanged) and stores the pack plus audit row; with explicit `sources` it builds explicitly and stores. `GET /api/context-packs` now returns the same `settlement` computed from the preview, and the Costs view `ContextPackPanel` renders a per-source and total budget settlement table from that API response. See `console/docs/proof/R600-context-pack-build-tool.md`.

> R599 update: ranking now matches whole tokens (camel-case and plural/verb suffix aware) with section-local IDF weights, so `r593-02` reaches `hnd_r592`; minimum shares are 15% handovers, 24% prompts and 24% traces, and at small limits spare budget above minimums moves to the highest-demand unmet section when its top item is trimmed or dropped. Limits 200–4000, hard limit 900 and `POST /api/context-packs/build` are unchanged; see `console/docs/proof/R599-token-savings.md`.

## Sources and priority

Sources are read from the local stores under `AGENT_ENV_HOME`:

- **handovers** (priority 1) — `HandoverStore` records with summary, done,
  next and blockers; optional `projectId` filters them.
- **prompts** (priority 2) — `PromptHistoryStore` entries with profile, tool,
  outcome, tokens and optional `projectId` (recorded from
  `rawArgs.projectId`/`project` on tool calls).
- **traces** (priority 3) — `TraceStore` tool events with status, duration,
  tokens and optional `meta.projectId`.

Section order is fixed: `handovers > prompts > traces`. Inside a section, items
are ranked by score = base importance + 0.35 × recency (relative to the newest
item in the section, 30-day window) + 0.25 × query term overlap. Ties use
timestamp descending, then id ascending. Errors and blocked handovers get a
higher base importance.

## Packaging, token counter and clipping

- The token counter uses the shared local `ceil(chars / 4)` estimate
  (`tokenEstimate: "ceil(chars/4)"`). No model call is made to count tokens.
- The package starts with a fixed header: version, hard limit, query, project,
  period and priority line. No wall-clock timestamp is included in the package.
- Sections are filled greedily in priority order. When an item does not fit
  whole but its fixed header/line fits, its body is shortened to fit
  (`reason: "trimmed-to-fit"`); otherwise it is dropped (`reason: "budget"`).
  Every clipped item records original tokens, included tokens and dropped tokens.
- A final guard truncates the package if needed, so `usedTokens` never exceeds
  `limitTokens`. The result records `bytes`, `chars`, `usedTokens`,
  `limitTokens`, `remainingTokens`, `utilizationPct`, `clippedSections`
  (sections with at least one clipped or shortened item) and `clippedItems`.
- All text is redacted with `redactText` plus configured secret values before
  it can enter the package.

## Determinism and hash

The same source history, traces, query, project, period and limit produce the
same package text and the same SHA-256 hash. The hash is computed over the exact
package UTF-8 text. A stored pack keeps the redacted package text, hash, byte
size, token counter, clipped sections/items, limit source, key id, project,
period, actor, source and `createdAt` (stored separately from the package).

## Limits: default, project, key, request

Limits are integers from 200 to 4000 tokens (default 900, from
`AGENT_ENV_CONTEXT_PACK_BUDGET`). State lives in
`AGENT_ENV_CONTEXT_PACK_STATE_FILE` (default `$AGENT_ENV_HOME/context-packs.json`,
mode 0600, up to 50 stored packs).

Resolution order:

1. default limit (or stored default override),
2. project limit overrides the default,
3. key limit applies only when it is lower than the project limit (a key limit
   can tighten but not raise the project limit),
4. a requested limit (`tokenBudget`/`--limit`) applies only when it is lower
   than the base limit; it can never raise it.

## Console API and UI

All routes require `traces:read` + admin scope; a normal agent key gets 403.

- `GET /api/context-packs?period=24h|7d|30d|all&project=ID&query=TEXT&key=TOKEN_ID`
  returns the live preview (package, token meter, sections, clipped items with
  reasons, hash, bytes), stored packs filtered by period/project, resolved
  limits, project list, and recent build audit rows. It records a
  `context_pack_preview` audit row.
- `POST /api/context-packs/build` accepts `{ projectId?, period?, query?,
  keyId?, tokenBudget? }`, stores the pack and records a `context_pack_build`
  audit row with hash, bytes, tokens, limit source and clipped sections.
- `PUT /api/context-packs/limits` accepts `{ scope: "default"|"key"|"project",
  id?, limit }` and records `category: "limit"`, `action: "update"`.
- `DELETE /api/context-packs/limits` accepts `{ scope, id? }` and records
  `category: "limit"`, `action: "delete"`.
- Invalid project ids and limits outside 200–4000 return 400.

The Costs view lazy-loads `ContextPackPanel` (`data-r592-context-pack`). It
shows the token meter (`used / limit`, percent bar and remaining tokens), hash,
size, active limit and source, the three sections with included/clipped counts,
the list of clipped items with reason (`no room in limit` / `shortened to fit`),
the package preview, limits summary, recent build audit rows, period and
project selects, query input, refresh and build buttons. Non-admin 403 hides the
panel completely. Polish uses NBSP and plural forms (`1 pakiet`, `2 pakiety`,
`5 pakietów`). 67 new `r592.pack.*` keys cover pl/en/de/es/fr/uk
(9,193 keys total, 0 gaps).

## MCP tool action and CLI

- Existing `context_optimizer` tool has a new `action: "build"` with `query`,
  `projectId`, `period` and `tokenBudget`; it resolves the key limit from the
  calling key id, builds and stores the pack, returns hash/bytes/metrics/sections/
  clipped and writes a `context_pack_build` audit row. Existing `pack`,
  `feedback` and `history` actions are unchanged.
- CLI counts and prints a pack without sending anything to a model:

```bash
cd console
npx tsx scripts/context-pack-cli.mts --query "release checklist" --project mcp-aio
npx tsx scripts/context-pack-cli.mts --query "release checklist" --limit 400 --json
npx tsx scripts/context-pack-cli.mts --project mcp-aio --period 7d --key tok_demo --save
npm run context:pack -- --query "release checklist" --json
```

Options: `--query`, `--project`, `--key`, `--limit` (200–4000), `--period`
(`24h|7d|30d|all`), `--json`, `--save`. JSON output includes
`sentToModel: false`, package, hash, bytes, token metrics, clipped items and
source counts. Without `--save`, the CLI does not write a pack.

## Tests and proof

`console/tests/r592-context-pack.test.ts` (added to the console plan/shard 4,
171 commands total, 100 in shard 4) covers the pure builder (determinism,
hash, hard limit, priority, clipping reasons, redaction), the store (per-key/
project/request limit rules, saved hash/bytes/clipped, mode 0600), a real
server (admin preview with filters and deterministic hash, 403 non-admin on
preview/build/limits, limit PUT/DELETE with config audit, build with stored
metadata and audit, MCP `context_optimizer` action `build`), the CLI (JSON,
human output, determinism, `--save`, no model call), and the rendered panel
(token meter, clipped reasons, preview, filters, build, audit, 403 hiding,
Polish plurals, six languages).

Proof: `console/docs/proof/R592-context-pack.md` with PL/EN/DE screenshots.
R599 proof: `console/docs/proof/R599-token-savings.md`. R600 proof: `console/docs/proof/R600-context-pack-build-tool.md`.

## R600 MCP tool and budget settlement

- `context_pack_build` is registered in `optimization_advice` (console registry: 400 tools in 53 groups; `ops` profile 232 entries; `full` 400). The MCP input schema requires `task` and rejects a `tokenBudget` outside 200–4000 with `INVALID_ARGUMENTS` and a readable message before the handler runs.
- `console/agent-env-mcp-server/src/lib/context-pack-settlement.ts` computes per-source `allocatedTokens` = `section.budgetTokens`, `usedTokens` = `section.tokens`, `returnedTokens` = `max(0, allocated - used)`; totals are `allocatedTokens` = `limitTokens`, `sourceAllocatedTokens`, `headerTokens` = `limitTokens - sourceAllocatedTokens`, `unallocatedTokens` = `limitTokens - sourceAllocatedTokens - headerTokens`, `usedTokens` = sum of source used, and `returnedTokens` = sum of source returned. With data, `sourceAllocatedTokens + headerTokens === limitTokens`; with empty sources all source budget is reported as `unallocatedTokens`.
- `console/tests/r600-context-pack-build-tool.test.ts` proves MCP returns the same package and hash as API for the same inputs, per-source allocation sums to the hard limit, over-limit and out-of-range requests fail with a readable error, empty data does not crash the tool, explicit sources work, pack/audit are stored, GET returns settlement, and the JSDOM panel renders the real API settlement table and total.
- `POST /api/context-packs/build` behavior is unchanged; only GET adds `settlement`. Console `ContextPackPanel` additions use the 8 new `r592.pack.*` keys across six languages (9,193 keys total, 0 gaps).
