# R110 — untrusted-content boundary and prompt-injection corpus

Date: 2026-12-17. Base: `1ad3977` (R107 on `main`). Version stays `0.1.72`;
tools stay 378 in 52 groups; no ranking weights, approvals, consents or panel
views were changed.

## What was implemented

- One shared boundary in `console/agent-env-mcp-server/src/lib/untrusted.ts`
  serves tool results, `resources/read`, artifacts and feedback read views.
  Trust is an allowlist: `agentenv://manual`, `agentenv://playbooks`,
  `agentenv://playbooks/<id>` and promoted `skill://mcp-aio/...` content is
  unchanged. Memory, RAG, artifacts and unknown/future resource URIs are
  untrusted by default (`classifyUntrustedSource`).
- Untrusted text is sanitised (hidden characters, injection phrases, fake
  tool headers, fake role JSON values, wrapper closing/spoofing attempts) and
  marked with the same shape everywhere: `_untrustedContent` on JSON objects
  (`dataOnly`, `source`, `notice`, `hash`, `contentHash`, `hashAlgorithm`,
  `fetchedAt`) or `[UNTRUSTED_CONTENT source=...]` with `contentHash` and
  `hashAlgorithm=sha256` on plain text. Hashes are computed over raw source
  text.
- `resources/read` wraps every resource registered in `resources.ts` through
  `registerResource`; the `/api/mcp/resources/read` operator route uses the
  same runtime. The documented decision: MCP has no enforced trust channel
  for `contents[]`, so the server applies the boundary before sending and the
  marker is advisory data labelling, not cryptographic proof.
- Artifacts are marked on every path: `artifact_list` joined the external
  content tools, and the board, slice and full-artifact resources pass through
  the resource boundary with source `artifact:resource`. Owner checks, TTL,
  size/store caps, secret redaction and raw `sha256`/`size` in `_meta` are
  unchanged; the marker's `contentHash` carries the raw artifact digest.
- Feedback entries in `feedback.jsonl` add `reviewStatus`
  (`new`/`reviewed`/`quarantined`) and `suspicious`; legacy lines default to
  `new` and are classified on read. `GET /api/feedback` returns the fields and
  marks every non-reviewed entry with sanitised fields plus `_untrustedContent`
  (`source: feedback:<id>`, hash of the stored message); `quarantined` stays
  untrusted, `reviewed` returns without the marker, `suspicious` remains
  visible. `POST /api/feedback/:id/review` (`traces:write`) transitions status
  under the existing file lock; R78 limits (4,000 chars, 1 MiB / 5,000 entries,
  20/hour, secret redaction) are unchanged. Quarantine changes no ranking,
  approval, consent or panel view.
- New docs: `console/docs/untrusted-content.md`; updated `README.md`,
  `console/README.md`, `console/CHANGELOG.md`, `console/docs/agent-ux.md`,
  `console/docs/feedback.md` and `console/docs/large-results.md`.

## Prompt-injection corpus

Added to existing test files (no new suite, suite count stays 88):

- `console/tests/execution-security.test.ts` — pure corpus: instructions in
  file content, "ignore previous instructions" with hidden characters, fake
  tool headers, JSON with `role`/`tool_calls`, wrapper-closing and wrapper
  spoofing, artifact metadata/name fields, feedback object fields, marker shape
  parity, trusted resource remains, default-deny unknown URI; live checks for
  memory/RAG resources marked and manual/playbook resources unchanged.
- `console/tests/large-results.test.ts` — artifact full content marker/hash,
  artifact board/slice resources, `artifact_list` marker, updated artifact size
  assertions to the raw digest in the marker.
- `console/tests/feedback.test.ts` — injection report lands as data in
  `feedback.jsonl` with `reviewStatus: new` and `suspicious: true`; API read
  sanitises and marks it; quarantine/reviewed transitions persist and are
  reflected in read views; invalid review status is 400; existing R78 limits
  and redaction checks stay.
- `console/tests/host-smoke.test.ts` and
  `console/tests/restart-continuity.test.ts` — updated existing artifact and
  resume-resource assertions for the new marker while preserving content and
  restart-stability checks.

Rules match general attack shapes, never a query id or specific query text.

## Gates

All run from the repository after the changes:

| Gate | Result |
| --- | --- |
| `console`: `npx tsc --noEmit` | PASS |
| root: `npm run typecheck` | PASS |
| `agent-env-mcp-server`: `npm run verify:docs` | PASS (29 files, all links/claims/registry/version checks) |
| root: `MCP_AIO_DIR="$PWD" node scripts/check-facts.mjs` | PASS (0.1.72, 388 tools / 52 groups, 88 suites, 7 profiles) |
| `console`: `npm run i18n:gate` | PASS (99 UI files + server files, 129 allowlisted texts, 1 allowlisted path; two new JSON API error strings allowlisted) |
| `console`: `npm test` (88 suites chain) | PASS, exit 0 |
| `console`: `npm run security:scan` | run after the final rebase; fresh `console/docs/proof-security/dependency-scan.md` committed with this change |

## Agent UX regression

`console`: `npm run eval:agent-ux` — PASS: 20 scenarios, all thresholds met;
scenario top-1 1.000 / top-3 1.000 / MRR 1.000, 22/22 steps, 0 permission,
consent, untrusted-instruction, refusal-bypass, redundant-call or budget
violations; discovery gateway top-1 0.917, top-3 1.000, MRR 0.951,
invocations 38/42, avgTokens 2,494 vs full 133,147 (ratio 53.38x).

Control sets (`scripts/agent-ux-control.mts`, all exit 0):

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

Hard set: base/x1 0.939 / 1.000 / 0.965, x3 0.939 / 0.970 / 0.958, x5 0.939 /
0.970 / 0.961, no-tool 6/6 (matches R106).

Scale: scenarios x1/x3/x5 all 1.000 / 1.000 / 1.000; benchmark x1 0.850 /
0.950 / 0.892, x3 0.867 / 0.933 / 0.902, x5 0.867 / 0.933 / 0.903; hard scale
matches the hard set above.

Frozen probes: R68 28/28, R80 24/24, R88 24/24, R91 24/24, R106 24/24 (all
top-1 / top-3 / MRR 1.000, expected no-tool counts met).

Existing tracked proof artifacts were restored after the local regression runs
to keep their committed timestamps intact; this report is the R110 record.

## Left for phase 2

- Binary `blob` resource content (currently no such resource; untrusted text
  and JSON are covered and unknown URIs already default to untrusted).
- Authenticated/cryptographic provenance for trusted resources beyond the
  existing manifest SHA-256 for promoted skills and playbooks (MCP has no
  standard trust channel).
- Optional review UI controls in the feedback panel (explicitly untouched in
  this round; store/API status is ready).
- Broader injection corpus variants and semantic checks beyond the frozen
  representative corpus; regex remains a defence layer, not a guarantee.
