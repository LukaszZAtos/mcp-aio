# Large tool results (R86)

R86 implements gap L4 from the round 11 research
(`docs/research/round11-2026-12.md`): a tool result is either **complete** or
**stored as an artifact with a `resource_link`**. The server never returns a
silent preview that looks like the whole answer.

## Contract

- The inline limit is measured in **UTF-8 bytes** of the text result. The
  default is 24,000 bytes (`AGENT_ENV_MAX_OUTPUT_CHARS`, read with the old
  name). A request can lower or raise it with `?maxOutputChars=` between 1,000
  and 200,000. A tool can declare a lower limit for its own result
  (`fs_read`, `web_fetch`, `browser_open`, `git_diff`, `mcp_apps_diff`,
  `app_logs`, `http_request`, `code_mode_exec`); the effective limit is the
  smaller of the request limit and the tool limit.
- A result **at or below** the limit is returned unchanged, with no envelope
  and no `resource_link`.
- A result **above** the limit is stored in full in the artifact store and the
  tool result contains:
  - a short text summary (`complete: false`, `incomplete: true`,
    `spilledToArtifact: true`, `artifactId`, `sha256`, `tool`, `totalBytes`,
    `totalChars`, `totalLines`, `returnedBytes`, `previewBytes`,
    `omittedBytes`, `inlineBudgetBytes`, `headPreview`, `tailPreview`,
    `expiresAt`, `clientSupportsResources`);
  - a standard MCP `resource_link` content block: `uri`
    (`agentenv://artifacts/<id>/content`), `name`, `title`, `description`
    (which carries the `sha256:` digest and the read instructions),
    `mimeType: "text/plain"` and `size` in bytes;
  - a `retrieval` object with the `resources/read` URI, `artifact_read` /
    `artifact_grep` calls and `GET /api/artifacts/<id>`;
  - `message` and `whereIsTheRest` naming the exact number of omitted bytes
    and the URI of the complete artifact.
- A tool with an output schema gets the existing trim notice as
  `structuredContent` (`trimmed: true`, `artifactId`, `resourceUri`,
  `totalChars`, `inlineBudgetChars`), so the structured side is never a cut
  object.

### Old clients without `resources`

When the request does not declare the MCP `resources` capability, the text
summary carries `clientSupportsResources: false`, `incomplete: true` and an
explicit `oldClientFallback` sentence: the inline preview is incomplete, and
the rest is in artifact `art_…` at `agentenv://artifacts/<id>/content`, read
with `artifact_read({ artifactId, offsetLine, limitLines })`,
`artifact_grep`, or `GET /api/artifacts/<id>`. A client that declares
`resources` gets `clientSupportsResources: true` and the same `resource_link`
without the fallback sentence. In both cases the `resource_link` block is
present and the text block is first.

### Complete mode

A caller can opt in per request with `?largeResults=complete` (or
`AGENT_ENV_LARGE_RESULTS_MODE=complete`) to receive the full result inline.
The result keeps its original fields and adds `complete: true`,
`incomplete: false`, `omittedBytes: 0`, `returnedBytes: totalBytes`, the
`resource_link` block and the same `retrieval` object. The complete result is
still stored as an artifact and redacted the same way. The default mode is
`artifact` (`?largeResults=artifact`).

### No room for an artifact

The artifact store does not cut content. When a single result is above the
per-artifact cap (24 MB by default) or the store cannot fit it, the tool call
returns an error with code `RESULT_TOO_LARGE` (or `RESULT_ARTIFACT_FAILED`) and
a hint to ask for a smaller range, filter or page. It never falls back to a
silent preview.

## Artifact store

- Directory: `$AGENT_ENV_HOME/artifacts` (override with
  `AGENT_ENV_ARTIFACTS_DIR`).
- Name: `art_<16 lowercase hex>`; the id is derived from the owner and the
  SHA-256 of the content, checked against the same regular expression and
  resolved inside the artifacts directory. A file never leaves that directory.
- Complete content: `resources/read` on `agentenv://artifacts/<id>/content`
  returns the complete immutable text (`text/plain`), with `sha256` and `size`
  in `_meta`. The existing `agentenv://artifacts/<id>` resource stays the
  first-200-lines slice for the console panel, and `agentenv://artifacts`
  lists the board. Since R110 all three artifact resources and `artifact_list`
  are untrusted content: metadata and text are sanitised and marked with the
  shared boundary (`_untrustedContent` on JSON, a `[UNTRUSTED_CONTENT
  source=artifact:resource]` trailer with `contentHash` on full text). The
  artifact `sha256` in `_meta` and marker stays the raw stored-file digest;
  sanitisation can shorten the returned body, so compare that hash, not a hash
  of the marked text. See [untrusted-content.md](untrusted-content.md).
- Redaction: every artifact passes through the audit redactor (`redactText`)
  with the active store secrets and the known secret patterns before it is
  written. A result with a secret is stored with the secret replaced; the
  raw secret never reaches disk, the envelope, the artifact resource or the
  `resource_link`.
- TTL and space: 24 hours by default (`AGENT_ENV_ARTIFACT_TTL_MS`); expired
  records and files are pruned on the next store operation. The store keeps at
  most 200 entries (`AGENT_ENV_ARTIFACT_MAX_ENTRIES`), 24 MB per artifact
  (`AGENT_ENV_ARTIFACT_MAX_BYTES`) and 128 MB in total
  (`AGENT_ENV_ARTIFACT_MAX_STORE_BYTES`); when the store is full the least
  recently used artifacts are evicted first, and the new artifact is never cut.
- Ownership: every artifact records the caller token id (`ownerId`). A token
  sees only its own artifacts in `resources/list`, `resources/read`,
  `artifact_list`, `artifact_read`, `artifact_grep` and `artifact_delete`,
  and on the console REST routes `GET /api/artifacts`, `GET /api/artifacts/:id`
  and `POST /api/artifacts/:id/grep` (R182), and in the run/trace detail
  routes `GET /api/runs/:id` and `GET /api/traces/:id` (R193). Another token gets "not found"
  (REST 404) and cannot tell that the artifact exists; list and `stats` count
  only the caller's artifacts. The operator (admin token or the console
  endpoint) sees all artifacts. A legacy record without an owner is visible
  to the operator only. Identical content from two callers produces two
  distinct artifacts.

## Tools covered

The mechanism is generic: the runtime processes every non-error tool result
through the same envelope, including list, search and report tools. On top of
that, the tools that used to cut their own text are changed to return the full
text and declare their byte limit, so the envelope handles the overflow:

| Tool | Old behaviour | Now |
| --- | --- | --- |
| `fs_read` | `capText` preview with `truncated: true` | complete slice or artifact |
| `http_request` | `capText` preview | complete body or artifact |
| `web_fetch` | `capText` preview at `maxChars` | complete text or artifact |
| `browser_open` | `capText` text and HTML | complete text or artifact |
| `app_logs` | `capText` logs | complete logs or artifact |
| `git_diff` | `capText` diff at `maxChars` | complete diff or artifact |
| `mcp_apps_diff` | `capText` diff | complete diff or artifact |
| `code_mode_exec` | `preview` object at 40,000 chars and a cut text | complete payload or artifact |
| workflow step outputs | `.slice(0, 16_000)` | complete output or artifact |

Explicit, user-requested limits stay explicit and are not silent cuts:
`doc_to_markdown` (`maxChars` + `truncated: true` + warning), `archive_read`
(`maxBytes` / `maxEntries` + warnings), `symbol_search` (`limit`, at most 200,
with `truncated: true`), `sandbox_exec` (a hard output limit returns
`SANDBOX_OUTPUT_LIMIT` with `truncated: true`) and list tools with cursors and
`pagination`. `artifact_list`, `artifact_read`, `artifact_grep` and
`artifact_delete` are exempt from spilling so reading an artifact never creates
another artifact.

## Bounded file reads (R195, R204)

Whole-file reads check the file size before `readFile` (`readTextFileCapped` in
`console/agent-env-mcp-server/src/lib/bounded-read.ts`). An oversized file
returns a controlled error with the limit and env hint instead of exhausting
the 192 MB heap; state JSON over the limit is not quarantined or treated as
corrupt.

| Where | Default limit | Env var | Behaviour over limit |
| --- | --- | --- | --- |
| `AdviceStore` (`advice.jsonl`) | 8 MiB | `AGENT_ENV_ADVICE_MAX_BYTES` | `append` keeps the newest lines that fit under a lock; `list` fails with a clear error |
| `BudgetStore` (`budgets.jsonl`) | 16 MiB | `AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES` | locked append; over the limit the oldest lines are dropped; read fails with a clear error |
| `ConsentStore` (`consents/consents.jsonl`) | 16 MiB | `AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES` | locked append; over the limit the oldest lines are dropped; read fails with a clear error |
| `RouteStore` / `ReceiptStore` (`routing/routes.jsonl`, `routing/receipts.jsonl`) | 16 MiB / 32 MiB | `AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES`, `AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES` | locked append; over the limit the oldest lines are dropped; read fails with a clear error |
| `OutcomeStore` (`outcomes/outcomes.jsonl`) | 16 MiB | `AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES` | locked append; over the limit the oldest lines are dropped; read fails with a clear error |
| `GroundedReflectionStore` (`reflections/grounded.jsonl`) | 16 MiB | `AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES` | locked append; over the limit the oldest lines are dropped; read fails with a clear error |
| `goals` `file_exists` + `expectedText` | 8 MiB | `AGENT_ENV_GOAL_FILE_MAX_BYTES` | criterion `failed` with evidence `plik ... za duzy do sprawdzenia wzorca`, file not read |
| `FeedbackStore` (`feedback.jsonl`) | 1 MiB (same as write cap) | `AGENT_ENV_FEEDBACK_MAX_BYTES` | read fails with a clear error; the write cap keeps the file bounded |
| `readJsonStateFile` / JSON state stores | 64 MiB | `AGENT_ENV_STATE_MAX_BYTES` | `{ ok: false, corrupt: false, tooLarge: true, error }`; callers throw the error, no quarantine copy |
| workflows state | 16 MiB | `AGENT_ENV_WORKFLOW_STATE_MAX_BYTES` | read fails with a clear error |
| webhooks + deliveries | 1 MiB | `AGENT_ENV_WEBHOOK_STATE_MAX_BYTES` | read fails with a clear error |
| state archive read (verify/import/restore) | 512 MiB | `AGENT_ENV_STATE_ARCHIVE_MAX_BYTES` | refused before `readFile`, nothing read |
| `state export` / restore source directory | 64 MiB per file, 512 MiB total | `AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES`, `AGENT_ENV_STATE_ARCHIVE_MAX_BYTES` | refused, no partial archive written / nothing changed |
| backup manifest and verification | SHA-256 streaming | `AGENT_ENV_BACKUP_SCHEMA_MAX_BYTES` (default 16 MiB, schema detection only) | checksum computed from a stream for any file size; larger schema files get `schemaVersion: null` |
| `BudgetStore` journal (`budgets.jsonl`) | 16 MiB | `AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES` | `events()` fails with a clear error before `readFile` |
| `ConsentStore` (`consents.jsonl`) | 16 MiB | `AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES` | `list()` fails with a clear error before `readFile` |
| `PriceStore` catalog (`prices.json`) | 1 MiB | `AGENT_ENV_PRICE_CATALOG_MAX_BYTES` | `read()` fails with a clear error; a missing/corrupt catalog still falls back to the seed |
| `RouteStore` (`routes.jsonl`) | 16 MiB | `AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES` | read fails with a clear error |
| `ReceiptStore` (`receipts.jsonl`) | 32 MiB | `AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES` | read fails with a clear error |
| `OutcomeStore` (`outcomes.jsonl`) | 16 MiB | `AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES` | read and corruption scan fail with a clear error |
| `GroundedReflectionStore` (`grounded.jsonl`) | 16 MiB | `AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES` | read fails with a clear error |
| `UsageLearningStore` state / caller file | 256 KiB (same as write cap) / 8 MiB default (32 × cap) | `AGENT_ENV_USAGE_LEARNING_MAX_BYTES`, `AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES` | `init()` rejects with a clear error instead of starting empty |
| `rag.indexWorkspace` single file or directory entry | 256,000 bytes (fixed) | — | skipped, not read into memory |
| `agent-efficiency-hub` workspace source (`fuzzyPatchFile`, `extractSymbolSkeleton`) | 1 MiB | `AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES` | tool fails with a clear error before `readFile` |
| sandbox `readFileInSandbox` / `listFiles` | 2 MiB read cap (same as write cap) / streaming hash | `AGENT_ENV_SANDBOX_FILE_MAX_BYTES` | read fails with a clear error; `listFiles` hashes any size from a stream |
| skill import download body (`console/agent-env-mcp-server/src/sources/import.ts`) | 256 KiB | `AGENT_ENV_SKILL_IMPORT_MAX_BYTES` | rejected by `Content-Length` or stream counter; the skill is not saved |

Sparse files (`truncate`) in `console/tests/state.test.ts` and
`console/tests/self-improvement.test.ts` cover the over-limit paths without a
large memory allocation.

## Locked, bounded journals (R205)

The append-only journals above (budgets, consents, routing decisions and
receipts, outcomes, grounded reflections) share one helper,
`appendJsonlLine` in `console/agent-env-mcp-server/src/lib/append-log.ts`. It
holds `withLock` (one lock name per journal, inside the journal directory) for
the whole write, appends a line while it fits the limit, and when the limit
would be passed it drops the oldest lines and replaces the file atomically.
Two processes writing at the same time do not lose lines; an oversized file
left by an older release is pruned on the next append and reads fail with the
clear `too large to read` error until then. Line format and file paths stay
the same.

## Protocol and tests

`console/tests/large-results.test.ts` runs the real app over HTTP with the
2026-07-28 envelope and checks:

- a small result is unchanged;
- a result exactly at the limit (byte count 1,000) stays inline, and one byte
  more becomes an artifact;
- `resource_link` carries URI, mimeType, size and the digest in its
  description; `resources/read` on the URI returns the complete text whose
  SHA-256 and byte size equal the artifact manifest, and the secret is
  redacted;
- a client with `resources` gets `clientSupportsResources: true`; a client
  without it gets `incomplete: true` and the explicit old-client fallback;
- complete mode returns the full result with `complete: true`,
  `omittedBytes: 0` and the `resource_link`;
- `http_request` and `code_mode_exec` over the limit use the same envelope and
  no longer return `preview`/`truncated` cuts;
- a second token cannot read or list the artifact, while the operator endpoint
  can;
- artifact TTL, per-artifact cap, total store cap, safe names and owner-scoped
  dedupe work, and the test removes every temporary file.

The test does not leave artifacts behind: it removes its temporary home and
unit-test directory in `finally`. Host client flows (Claude Code, VS Code) are
not run here; check on your side that a host reading `resource_link` follows
`resources/read` and that a host without resources shows the fallback text.

## Read-once and compact fs_read (R450 / T175)

`fs_read` keeps its default full-body response and adds two optional arguments
(no new tool; the registry stays at 382 tools in 52 groups):

| Argument | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `sha256` | string, ≤80 | no | | Last full-file hash from `fs_read`, as 64 hex or `sha256:<hex>`; unchanged returns no body |
| `compact` | boolean | no | `false` | Head/tail key lines; the full file is stored in the artifact store |

Every `fs_read` response now carries `sha256` (SHA-256 of the full UTF-8 file
content) and `contentId` (`sha256:<hex>`), even for an explicit `startLine` /
`endLine` range, so the caller has the hash for the next guard call. Omitting
`sha256` keeps the old behaviour and returns the requested full content.

With `sha256`:

- the server stats the file, reads the current bytes and computes the full-file
  SHA-256 on every call;
- if this session already served the same shape (full file, the same line
  range, or compact) and the mtime, size and SHA-256 still match, it returns
  `{unchanged: true, bodyOmitted: true, sha256, contentId, message}` with no
  `content` field; a compact repeat also carries the existing `artifactId`;
- a changed file, a different line range or mode, a fresh session, or a
  missing/evicted cache entry returns a normal body with the new hash;
- the metadata cache is in memory per session (`FileReadSessionCache`), stores
  no file bodies, and is bounded (128 sessions, 200 entries per session); the
  generic 30-second Context Guard read cache exempts `fs_read`, so it cannot
  serve bytes after a file changed.

With `compact: true`:

- the preview keeps the first 20 and last 10 lines of the requested slice
  (the full file when no range is given), with an explicit omitted-line note;
- `ArtifactSpillStore` keeps the complete original (redacted with stored
  secrets, owner-scoped, deduplicated by owner + SHA-256, 24 h TTL and the
  existing size/count caps), and the response names `artifactId`, `artifactUri`,
  `artifactRead`, `artifactGrep`, `omittedLines`, `totalBytes`, `savedChars` and
  `savedEstimatedTokens`;
- read or grep the rest with the existing `artifact_read` and `artifact_grep`
  tools; a full `fs_read` without `sha256` (or a different shape) still returns
  the complete body.

Measured on a small offline example (120-line, 11,784-byte TypeScript file,
full-profile modern `tools/call`, real response text measured with
`gpt-tokenizer` `r50k_base@4.1.2`):

| Call | Response bytes | Measured tokens | Saving vs first read |
| --- | ---: | ---: | ---: |
| first full `fs_read` | 12,616 | 2,881 | — |
| repeat with matching `sha256` | 601 | 283 | 2,598 tokens (90.2%) |
| `compact: true` | 4,022 | 1,107 | 1,774 tokens (61.6%) |

The full file is still available in the compact artifact (line 58 needle found by
`artifact_grep`, and complete text returned by `artifact_read` in
`console/tests/large-results.test.ts`). Proof and method:
`console/docs/proof/r450-fs-read-once.md`.

## Token impact and counting

R86 itself changed no tool, schema, description or annotation. The tool
catalogue stays at 382 tools in 52 groups; the gateway profile stays at five
tools and 2,533 measured schema tokens, and the `tools/list` snapshot hash is
unchanged for R86. R450 later changes the `fs_read` schema and description (see
the read-once section above) and deliberately re-pins the snapshot and prefix
hashes. The tokens of a small tool result are unchanged except for the new
`sha256` and `contentId` fields; an over-limit result is replaced by the short
envelope (about 3 KB with both previews) plus one `resource_link` block, and
the full text lives in the artifact instead of the context.
