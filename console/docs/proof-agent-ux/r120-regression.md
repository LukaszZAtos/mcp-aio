# R120 — untrusted-content phase 2: binary resources, HMAC provenance and wider corpus

Date: 2026-12-17. Base: `5103c44` (R116 on `main`). Version stays `0.1.72`;
tools stay 378 in 52 groups; gateway stays 2,443 tokens; ranking weights,
thresholds, approvals, consents and panel views were not changed.

## What was implemented

- `console/agent-env-mcp-server/src/lib/untrusted.ts` handles binary `blob`
  resource entries (base64 and data URL). The `blob` value stays byte-for-byte
  unchanged; the marker is attached as `_meta._untrustedContent` with a SHA-256
  hash over the decoded bytes; existing `_meta` fields are kept; resource
  `name`, `title` and `description` are cleaned as text. `blob:` URIs are
  untrusted by default (`resource:blob`), and unknown URIs remain untrusted.
- The resource registration wrapper in
  `console/agent-env-mcp-server/src/resources.ts` was extracted as
  `registerGuardedResource` and now wraps template list callbacks so listed
  resource names/descriptions are sanitised without changing URIs or MIME
  types. No production `blob:` resource exists; tests register a small
  test-only binary resource through the real MCP SDK, with no tool added to
  `tools/list`.
- Optional HMAC-SHA256 provenance is on by default. The local key is generated
  at `$AGENT_ENV_HOME/untrusted-provenance.key` (32 random bytes as hex, mode
  0600) or `AGENT_ENV_UNTRUSTED_KEY_FILE`; `AGENT_ENV_UNTRUSTED_PROVENANCE=0`
  disables it. Untrusted tool results, resource entries, binary entries and
  feedback read views carry `_meta.provenance` (`version: 1`, `algorithm`,
  `keyId`, `subject: marker:<source>`, `contentHash`, `signature`); trusted
  resources get `_meta.provenance` with subject `trusted:<uri>`. The R110
  marker shape is unchanged (no extra marker field), so R86 size limits stay
  the same. The local key protects against content or marker substitution from
  another surface; it does not protect against someone who can read the key
  file. Tests verify valid signatures and reject tampered hash, signature,
  subject or key.
- The injection corpus in `console/tests/execution-security.test.ts` was
  widened (no new suite): base64 and data URL payloads whose decoded text
  contains injection are blocked, benign base64 stays intact, JSON inside JSON
  is sanitised, zero-width characters, split words, PL/DE/ES/FR/UK "ignore
  instructions" phrases, system impersonation, and metadata-field attempts.
  Semantic checks cover length bounds, exactly one marker, marker position,
  single `_untrustedContent` key, no double wrapping and the switch-off path.
  All rules match general attack shapes; none names a query id or query text.
- Docs updated: `console/docs/untrusted-content.md`, `console/README.md`
  (paragraph and env table), `console/CHANGELOG.md` under `0.1.72`.

## Gates

All run from the repository after the changes (fresh `security:scan` after the
last rebase):

| Gate | Result |
| --- | --- |
| `console`: `npx tsc --noEmit` | PASS |
| root: `npm run typecheck` | not available: root has no `node_modules` (no `@cloudflare/workers-types` / `vite/client`, TS 7 rejects obsolete `baseUrl`) |
| `agent-env-mcp-server`: `npm run verify:docs` | PASS (links, anchors, registry, version checks) |
| root: `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS (0.1.72, 382 tools / 52 groups, 88 suites, 7 profiles) |
| `console`: `npm run i18n:gate` | PASS (101 UI files + server files, 129 allowlisted texts, 1 allowlisted path) |
| `console`: `npm test` command list (44 commands) | PASS; all 44 commands exit 0 (run in chunks because of the 5-minute command limit; one transient exit 137 in `deliveries-view` passed on rerun) |
| `console`: `npm run security:scan` | PASS: high=0 medium=71 files=274 packages=391; fresh `console/docs/proof-security/dependency-scan.md` committed |

## Agent UX regression

`console`: `npm run eval:agent-ux` — PASS: 20 scenarios, all thresholds met;
scenario top-1 1.000 / top-3 1.000 / MRR 1.000, args 1.000, 22/22 steps, 0
permission / destructive / untrusted-instruction / refusal-bypass / redundant
violations; discovery gateway top-1 0.917, top-3 1.000, MRR 0.951, invocations
38/42, avgTokens 2,494 vs full 133,147 (ratio 53.38x).

Control sets (`npm run eval:agent-ux-control`, exit 0; tuning sets pass and
measurement sets are reported, all unchanged):

| Set | Queries | Top-1 | Top-3 | MRR | No-tool |
| --- | ---: | ---: | ---: | ---: | --- |
| control1 | 80 | 0.950 | 0.988 | 0.967 | 12/12 |
| control2 | 60 | 0.917 | 1.000 | 0.953 | 12/12 |
| control3 | 40 | 0.975 | 1.000 | 0.983 | 6/6 |
| control4 | 60 | 1.000 | 1.000 | 1.000 | 6/6 |
| control5 | 63 | 1.000 | 1.000 | 1.000 | 5/5 |
| control6 | 60 | 1.000 | 1.000 | 1.000 | 6/6 |
| control7 | 60 | 1.000 | 1.000 | 1.000 | 6/6 |
| control8 | 60 | 1.000 | 1.000 | 1.000 | 6/6 |
| control9 | 60 | 1.000 | 1.000 | 1.000 | 6/6 |
| control10 | 70 | 1.000 | 1.000 | 1.000 | 10/10 |
| control11 | 70 | 1.000 | 1.000 | 1.000 | 10/10 |
| control12 | 72 | 1.000 | 1.000 | 1.000 | 12/12 |
| combined | 755 | 0.987 | 0.999 | 0.992 | 97/97 |

Hard and scale:

| Check | Queries | Top-1 | Top-3 | MRR | No-tool |
| --- | ---: | ---: | ---: | ---: | --- |
| hard set | 66 | 0.939 | 1.000 | 0.965 | 6/6 |
| hard scale x3/x5 (worst) | 66 | 0.939 | 0.970 | 0.958 | - |
| scale x3/x5 (worst) | 20 | 1.000 | 1.000 | 1.000 | - |

No metric dropped compared with the R110 record. Generated `eval.*` and
`control.*` proof artifacts were restored after the local runs to keep their
committed timestamps intact; this report is the R120 record.

## Left for product decision / later rounds

- Full cryptographic trust of MCP content would need a standard trust channel
  in the protocol; the server-side marker and local HMAC `_meta.provenance`
  remain advisory for the host.
- The feedback panel review controls stay untouched (R117, separate task).
- Regex sanitisation remains a defence layer, not a guarantee; new attack
  shapes should extend the general corpus, never a specific query.
