# R473 — shared secret redaction and safe 64 KiB text reads

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`, console version
`0.1.75`.

This change stops tools from returning credentials in error/stderr/argv/output
text and stops text reads from silently losing or splitting characters at
64 KiB and above. It uses one shared redactor in both package copies and one
shared text-safety helper. Redaction is behaviour only, on by default, with no
new tool, group, profile, flag, version bump, publish or tag. The surface stays
392 tools in 52 groups, 20 hosts and 88 suites.

## 1. Shared default-on redactor

`console/agent-env-mcp-server/src/lib/redact.ts` and
`agent-env-mcp-server/src/lib/redact.ts` now catch the same credential shapes:

- URL credentials keep the username and mask the secret:
  `https://user:<fake-token>@host/repo` → `https://user:***@host/repo`. Bare
  token userinfo is `https://***@host/repo`.
- Query/fragment tokens: `access_token`, `refresh_token`, `id_token`, `token`,
  `auth`, `authorization`, `api_key`/`api-key`/`apikey`, `key`, `secret`,
  `client_secret`, `password`/`passwd`, `sig`, `signature`, `credential(s)`,
  `x-amz-signature`/`x-amz-credential`/`x-amz-security-token`,
  `private_token`, `sessionid`/`session_id`/`session`, `jwt`, `bearer`, `code`,
  `cookie`.
- Header values: `Authorization`, `Proxy-Authorization`, `Private-Token`,
  `X-Auth-Token`, `X-Api-Key`, `Api-Key`, `X-Access-Token`,
  `X-Amz-Security-Token`, `Cookie`, `Set-Cookie`, with optional
  `Bearer`/`Basic`/`Token`.
- Values printed in environment/assignment text: names ending or containing
  `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `API_KEY`/`APIKEY`, `PRIVATE_KEY`,
  `ACCESS_KEY`, `SECRET_KEY`, `CLIENT_SECRET`, `CREDENTIAL`, `AUTH`, or a
  prefixed `*_KEY`, including quoted JSON forms. The live environment snapshot
  also masks matching variables and their JSON-escaped forms.
- Provider/credential formats: `ghp_`/`gho_`/`ghu_`/`ghs_`/`ghr_`,
  `github_pat_`, `xoxb-`/`xoxp-`/`xoxa-`/`xoxr-`/`xoxs-`, `AKIA`/`ASIA`,
  `sk-`/`sk-proj-`/`sk-live-`/`sk-test-`, `AIza`, JWT `eyJ...`, PEM private
  keys, `Bearer` values and `aenv_` tokens.
- `redactMessage` masks sensitive object fields too (`token`, `apiKey`,
  `password`, `secret`, `credential(s)`, `authorization`, ...). The fresh
  `token` field of `token_create`, `agent_create` and `agent_rotate_token`
  survives through both content blocks and `structuredContent`; every other
  secret in those answers is still removed.

### Raw before and redacted after (shared redactor)

The fixture below uses only synthetic values marked `R473_FAKE_*`:

```text
RAW BEFORE
https://user:R473_FAKE_REMOTE_TOKEN_0001@example.invalid/repo.git
https://example.invalid/repo?access_token=R473_FAKE_QUERY_TOKEN_0002&ref=main
Authorization: Bearer R473_FAKE_HEADER_TOKEN_0003
R473_SIGNING_KEY=R473_FAKE_ENV_KEY_0004
password=R473_FAKE_PASSWORD_0005
```

```text
REDACTED AFTER
https://user:***@example.invalid/repo.git
https://example.invalid/repo?access_token=[REDACTED]&ref=main
Authorization: [REDACTED]
R473_SIGNING_KEY=[REDACTED]
password=[REDACTED]
```

The new test (`console/tests/r473-secret-redaction.test.ts`) checks each form
in the console and standalone redactors, `formatSafeError` log lines,
`redactMessage` object fields, `redactToolResultForTool`, and fresh-token
preservation.

## 2. Real tool output against a temporary fixture

Harness: a temporary `mcp-aio` app under `/tmp/r473-proof-*` with the real
`createMcpAioApp` HTTP `/mcp` endpoint, an agent token and an admin token. All
credentials are synthetic fixture strings; no real credential is used.

### Git tool with a token in the remote URL

`git_status` was called with the real Git repository in the temp workspace.
`.git/config` had `[remote "origin"] url = ext::https://user:<fake-token>@example.invalid/repo.git`.

Raw config line (before redaction):

```text
url = ext::https://user:R473_FAKE_REMOTE_TOKEN_0001@example.invalid/repo.git
```

Actual `git_status` output finding (after redaction):

```json
{
  "key": "remote.origin.url",
  "value": "ext::https://user:***@example.invalid/repo.git",
  "file": ".git/config",
  "line": 7,
  "risk": "remote URL uses the ext:: transport, which runs an external command."
}
```

The token string is absent from the whole `git_status` response and the
username/shape is preserved.

### Failing command whose stderr holds a token

The real `sandbox_exec` tool ran (after the policy approval gate):
`node -e "process.stderr.write('fatal: Authorization: Bearer <fake-token>\n'); process.exit(1)"`.

Raw stderr before redaction:

```text
fatal: Authorization: Bearer R473_FAKE_STDERR_TOKEN_0002
```

Actual `sandbox_exec` output (after redaction; `isError: true`, `exitCode: 1`):

```json
{
  "ok": false,
  "backend": "directory",
  "exitCode": 1,
  "timedOut": false,
  "truncated": false,
  "stdoutTruncated": false,
  "stderrTruncated": false,
  "outputCapBytes": 24000,
  "stdoutBytes": 0,
  "stderrBytes": 57,
  "stdout": "",
  "stderr": "fatal: Authorization: [REDACTED]\n"
}
```

The same command started through the background `ProcessManager` produced
redacted `process_logs` lines and a redacted command summary.

### 64 KiB-plus file read at offset 0, mid-file and near the end

Fixture `large-r473.txt`: **112,300 UTF-8 bytes**, **112,100 characters**,
700 lines of 140+ characters; every 7th line contains the 4-byte emoji `😀`
so multibyte characters cross byte/chunk boundaries. All calls are against the
real app tools:

| Read | Request | Actual result |
| --- | --- | --- |
| Full read in one pass | `fs_read { path }` with `largeResults=complete` | `fullMatches: true`; returned **112,300 bytes / 112,100 chars**; exact file content, no replacement character or split emoji |
| Mid-file offset | `fs_read { path, startLine: 360, endLine: 364 }` | `midMatches: true`; first line `R473 line 0360: ...`, last `R473 line 0364: 😀 boundary character ...` |
| Near-end offset | `fs_read { path, startLine: 695, endLine: 700 }` | `nearEndMatches: true`; first `R473 line 0695: ...`, last `R473 line 0700: 😀 boundary character ...` |
| Default capped read | `fs_read { path }` (default inline budget 24,000) | spill envelope: `totalBytes: 112731`, `totalChars: 112531`, `inlineBudgetBytes: 24000`, `omittedBytes: 110327`, `returnedBytes: 2404`, `previewHasLoneSurrogate: false`, message names the artifact and omitted bytes |

Actual capped envelope excerpt:

```json
{
  "spilledToArtifact": true,
  "complete": false,
  "incomplete": true,
  "totalBytes": 112731,
  "totalChars": 112531,
  "inlineBudgetBytes": 24000,
  "inlineBudgetChars": 24000,
  "returnedBytes": 2404,
  "omittedBytes": 110327,
  "previewHasLoneSurrogate": false,
  "message": "This inline response is incomplete: 110327 of 112731 bytes are omitted from the preview. The complete result is stored as artifact art_...; read it with resources/read on agentenv://artifacts/art_.../content."
}
```

Root standalone `fs_read` was also run on the same fixture: it reports the
real file bytes (`112,300 bytes` → `109.7 KB`) in its header, full reads cover
lines 0001–0700, offset reads at 360 and 695 return exactly those lines, and
the shared `capText` notice states `characters truncated; cap <limit> chars,
total <real> chars` while safe-slicing surrogate pairs.

## 3. Read/cap implementation notes

- New shared `src/lib/text-safety.ts` in both packages: `safeSlice`,
  `safeHead`, `safeTail` never leave a lone surrogate at either cut;
  `decodeUtf8Capped` backs up to a complete UTF-8 boundary and returns
  `truncated`, `returnedBytes` and `totalBytes`.
- Console `capText` and root `capText` truncate with safe slices and state the
  cap and real total in the notice. Console `artifact_read` adds `maxChars`,
  `totalChars`, `totalBytes`, `returnedChars`, `truncated`, `lineTruncated`
  while keeping its existing pagination fields; `artifact_read` caps only with
  those fields and safe line excerpts. Context guard previews and artifact
  previews use safe head/tail slices.
- Compact `fs_read` stores `redactText(content, ...)` unconditionally (so the
  persisted artifact cannot contain an env/pattern token even without a
  SecretStore entry), caps the preview with a stated cap/real file size, and
  keeps the artifact readable with `artifact_read`/`artifact_grep`.
- Root `agent-env-mcp-server/src/proc/manager.ts`, console `console/agent-env-mcp-server/src/runtime/processes.ts`, console sandbox
  runner/store and test/eval runners decode child chunks with `StringDecoder`
  instead of `chunk.toString('utf8')`. Root process ring trimming and
  `proc_logs` offset reads align to code-point boundaries; `proc_logs` adds
  `capChars`, `realTotalChars`, `returnedChars` and a hint naming the applied
  cap and total when truncated. Root `fs_read` header uses
  `Buffer.byteLength(raw, 'utf8')` instead of string length.
- Root `agent-env-mcp-server/src/lib/web.ts` trims incomplete UTF-8 tails when a body is capped, reports
  `totalBytes` from `Content-Length` when present, and the web/http responses
  add `capBytes`/`capChars`/`realChars` when capped. Console `web_fetch` now
  decodes the body with `decodeUtf8Capped` instead of silently slicing bytes
  and reporting `truncated: false`; it adds `bytes`, `returnedBytes` and
  `capBytes` when capped.

## 4. Logs, outcomes, storage and proof output

- Console `installStderrRedaction()` patches `process.stderr.write` once in
  `createMcpAioApp`, `serveMcp`, the CLI `main` and the console server entry;
  root already calls its wrapper in bootstrap. `writeLog` now redacts the whole
  serialized JSON line, not only `msg`.
- Console `console/agent-env-mcp-server/src/store/outcomes.ts` filters the complete evidence object before it
  is appended to the JSONL ledger; console `console/agent-env-mcp-server/src/store/traces.ts` filters `args`,
  `error` and `meta` on every record; console `console/agent-env-mcp-server/src/store/webhooks.ts`/server audit
  fallback text is filtered; `console/agent-env-mcp-server/src/test/runner.ts` filters output, failures,
  explanation, display command and `last.json` outputTail; root tracing,
  outbound transport, tool results and `okJson`/`fail` use the shared filter.
- The proof harness output was written only through the redacted paths; the
  proof above records raw-before snippets only for clearly synthetic
  `R473_FAKE_*` fixture values and records redacted-after output from the real
  tool calls.

## 5. Checks

- Focused new test:
  `cd console && npx tsx tests/r473-secret-redaction.test.ts` →
  `PASS R473 secret redaction and 64 KiB reads: shared redactor, git remote, failing stderr, full/mid/end reads`
- Existing redaction/read suites: `browser-probe.test.ts`,
  `execution-security.test.ts` and `large-results.test.ts` passed on this tree
  (including R367/R463 redaction and exact-limit spill tests).
- Full gates on the final tree:
  - `cd console && npm test` → **PASS, exit 0** (all suites, including the new
    R473 test; 88 suites stay 88).
  - `cd console && npm run lint` (`tsc --noEmit`) → PASS.
  - `cd agent-env-mcp-server && npm run verify:docs` → PASS (29 files, links,
    anchors, counts, 88 documented tools for 88 registered, console catalogue).
  - `MCP_AIO_DIR=. node scripts/check-facts.mjs` from the repository root →
    `facts match: 0.1.75 with 392 tools in 52 groups, 20 hosts, 88 test suites,
    7 client profiles (local checkout)`.
  - `cd console && npm run verify:generated` → `PASS verify:generated: 19/19
    artifacts fresh` (after `npm run security:scan` refreshed its report and
    `node scripts/build-id.mjs --write` refreshed the build id).
  - `cd console && npm run security:scan` → `security:scan high=0 medium=116
    files=416 packages=391 poisoningTools=392 poisoningSkills=7
    poisoningBridge=0 poisoningFindings=3 poisoningExempted=3
    poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
    surfaceManifest=match report=docs/proof-security/dependency-scan.md`.
  - Root standalone redaction test after `npm run build` in
    `agent-env-mcp-server`: `node --test scripts/redaction.test.mjs` → 3/3 pass.
