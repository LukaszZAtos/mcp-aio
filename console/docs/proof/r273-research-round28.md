# R273 proof — research round 28

**Date:** 2026-12-19
**Baseline:** `main` at `c841a1b9` (R272 / T67) after `git fetch origin --prune` and `git pull --rebase origin main`.
**Scope:** research only. Added `console/docs/research/round28-2026-12.md` and this proof. No code, test, workflow, version, CHANGELOG, threshold, ranking, frozen set, tool surface, host count or dependency changed. `console/p3/` remains untracked and untouched. T66 was in flight and has no commit on `origin/main` at the baseline; its files were not touched.

## Commands and results

| Check | Result |
| --- | --- |
| `git fetch origin --prune && git pull --rebase origin main` | Fast-forward to `c841a1b9`; working tree clean except untracked `console/p3/` |
| `git log --oneline -5` | `c841a1b9` R272/T67, `9be823f9` R275, `dd22ba4a` R271/T62, `fd39b14c` R264, `aaec374f` R269/T64 |
| `curl -sS https://your-server.example/api/health` | HTTP 200, `{"ok":true,"name":"io.github.LukaszZAtos/agent-env","version":"0.1.72",...}` |
| `curl -sS -o /dev/null -w '%{http_code}' https://your-server.example/server-card` | 200 |
| `curl -sS -o /dev/null -w '%{http_code}' https://your-server.example/.well-known/ai-catalog.json` | 200 |
| `npm view agent-env-mcp-server version` | 404 Not Found |

## Evidence behind each gap

### G30 — host capability and sampling deprecation

- `console/docs/host-matrix.md` has 20 host rows with Apps, CC, EMA, Skills, Tasks, Events and protocol era; no elicitation, tool search, code mode, admin policy, live tool lists or sampling columns.
- `mcpclients.dev/features` (last updated 2026-12-14) lists 46 clients: Apps 15 + 6 partial, Tasks 3 + 3, Events 3 + 3, Skills 3 + 6, CIMD 24 + 4, ID-JAG 4 + 1, Elicitation 17 + 8, Live tool lists 16 + 10, Code mode 8 + 10, Tool search 27 + 7, Admin policy 25 + 9.
- `client-compatibility.md` (sampling section), `operator-runbook.md` (section 50) and `roadmap-2026-12-next.md` (D7) describe sampling without the SEP-2577 deprecation notice; the spec page `https://modelcontextprotocol.io/specification/2026-07-28/client/sampling` marks sampling deprecated as of 2026-07-28 and says new implementations should not adopt it.
- `console/tests/host-smoke.test.ts` has no capability-addendum check and no workspace sampling-default assertion tied to this note.

### G31 — CIMD plural auth-method transition

- `console/src/server/oauth-cimd.ts` `parseCimdAuthFields` accepts `token_endpoint_auth_methods_supported` as an array of `none` / `private_key_jwt`; `validateCimdDocument` sets `const authMethod: CimdAuthMethod = authFields.singular ?? 'none'` and then rejects when the array does not include `authMethod`.
- Consequence from static review: `{"token_endpoint_auth_methods_supported":["private_key_jwt"], "jwks":{...}}` (no singular field) resolves `authMethod` to `none`, which is not in the array, and throws `invalid_client` "metadata token_endpoint_auth_methods_supported is inconsistent".
- `console/tests/oauth-discovery.test.ts` covers `["none"]` and a singular `private_key_jwt` with plural included; it has no plural-only `private_key_jwt` and no ChatGPT-shaped document.
- Sources: OpenAI auth docs (ChatGPT production document uses `["none","private_key_jwt"]` plus singular preference; AS should choose from the intersection), SEP-3149 voting page (state "Not queued", status Draft, added GitHub 2026-12-16), Django OAuth Toolkit CIMD docs, Directus PR #28538, obsidian-mcp issue #422.
- No code was changed in R273; T69 is the proposed reproduction and fix.

### G32 — workspace symlink and TOCTOU containment

- `console/agent-env-mcp-server/src/lib/fsx.ts` `resolveInside` resolves the root and candidate and checks `relative`/`separator` only; it does not call `realpath` or `lstat` and does not open with `O_NOFOLLOW`.
- `console/agent-env-mcp-server/src/tools/workspace.ts` `resolveWorkspaceTarget` returns `{root, target: resolveInside(root, targetPath)}`; `fs_read` then calls `readTextFile(target)`, which opens by path and follows a symlink.
- `console/tests/capability-gaps.test.ts` covers client roots and path containment, and `capability-gaps.test.ts` line ~17372 covers `../../../../etc/passwd` and null bytes; no workspace symlink case exists in the test tree.
- `console/docs/events.md` says the `file.changed` watcher refuses a symlink; that guard is specific to the watcher and does not change the `fs_read` path.
- External lessons: GHSA-p9cv-8g75-4xcg (server-filesystem 2.1.0 path check then open by name; symlink swap returns an outside file), GHSA-rq2p-q7c4-6g27 (listing side), GHSA-f3r7-67gq-3pp6 and GHSA-3whj-m8jj-x97q (git confinement via symlink/`.git` pointer), GHSA-3vc8-qc33-7g2j (git_remote credential leak, fixed in v2.9.0 on 2026-12-18).
- Static review only; T70 must add a failing reproduction before any product fix.

### G33 — Tasks conformance fixtures

- `console/docs/mcp-conformance-extensions.md` (R271/T62): Tasks 0 pass / 9 fail / 1 skip; 27 failed checks; every failure starts at a fixed fixture tool (`greet`, `slow_compute`, `failing_job`, `protocol_error_job`, `confirm_delete`, `multi_input`, `test_tool_with_task`). `tasks-status-notifications` is a suite-side skip.
- `console/docs/mcp-conformance.md` (R264): audit is 75 pass / 9 fail / 52 skip; the 9 remaining failures are the same optional Tasks scenarios. The fixture adapter `console/scripts/mcp-conformance-fixtures.mjs` covers core fixtures, not Tasks fixtures.
- `tasks-required-task-error` expects `-32021` for a tool that requires the Tasks extension; our Tasks extension is opt-in and tools answer synchronously without it. T71 must keep that distinction visible rather than masking it.

### G34 and G35 — December SEPs, conformance PRs and SEP-3609 checks

- `console/docs/spec-2027-03-30.md` currently has rows 1–10 (SEP-3570, 3405, 3498, 2778, 3149, groups, Events title, CIMD draft-03, `_meta`, SEP-2792) and two "other tracked items" (SEP-3371, SEP-3635). It does not have rows for SEP-3609, SEP-3646, SEP-3602, call statements or conformance PRs #632/#633/#635/#638/#640/#556.
- Voting page `https://voting.modelcontextprotocol.io/p/seps` on 2026-12-19 lists SEP-3609 and SEP-3646 as Scheduled for the 2026-12-16 meeting, SEP-3635 In review (P1), SEP-3602 Not queued, SEP-3149 Not queued/Draft, SEP-3570 Not queued. SEP-3498 shows Voted with poll Accept 2026-12-11; its PR page still shows open/draft.
- Conformance releases page shows v0.2.0 as latest (2 days ago at access); PR #633 adds `http-request-security` for SEP-3609 (untrusted Host → 403/401, no CORS grant to unconfigured origins, non-JSON → 415). PR #640 adds `sep-9997-call-statements` (draft, updated 2026-12-19 02:05 UTC); Agents IG #31 went to vote 2026-12-18. PR #632 (SEP-3371) updated 2026-12-18; PR #638 (groups) notes no SEP number; PRs #635 (files) and #556 (agent discovery) remain open.
- `console/tests/transport-conformance.test.ts` has R269 header-trust rows and DNS rebinding checks, but no explicit non-JSON Content-Type row or wildcard CORS row; T73 proposes adding them without forcing a 415 status before SEP-3609 merges.

### G36 — context cost and history

- `console/docs/context-cost-model.md` has hand-computed formulas and USD tables; it explicitly omits conversation history, cache expiry, retries and provider minimums. T56 fields are linear until D13.
- New evidence on 2026-12-17/18: Field Logic (916 transcripts, 711 sessions, 57,451 requests, 11.6B tokens; 11.1B re-read context; median starting context 42,800; average carried 193,300; 37% of sessions above 150K), TokenBill updated 2026-12-18 (Notion 17,161 tokens; eight official servers 489–17,161; caching cuts monthly cost about 89%), Parasail 2026-12-16 (433,665 input tokens across 17 calls, 78% cache coverage, two prefix changes caused 52% of uncached input), thealpha context calculator updated 2026-12-18.
- T74 is P3 and only adds an executable check and a stated history sensitivity view; it does not change measured T55/T56/T65 numbers.

### G37 — distribution

- Live check on 2026-12-19: npm `agent-env-mcp-server` 404; `/api/health` 0.1.72; `/server-card` and `/.well-known/ai-catalog.json` 200.
- Registry snapshots on 2026-12-19: 96,349 servers (agentsindex, refreshed 2026-12-19; 72% remote); 97,993 latest-version records (getmcpindex week 51, Dec 16 snapshot); 99,452 records including deleted (getmcpindex stats, Dec 17); 97,434 (mcptoplist, Dec 18). The count depends on snapshot and definition; all show a large discovery surface where our package is absent.
- D3/D4/D10 remain open; no publish, tag or version change in R273.

## Gates

R273 changes docs only. Final results on 2026-12-19:

- `cd agent-env-mcp-server && npm run verify:docs`: exit 0 (`verify:docs 29 files`, 171 relative/repository links, console 400 tools in 53 groups / 88 suites, facts match).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0 (`facts match: 0.1.72 with 400 tools in 53 groups, 88 test suites, 7 client profiles`).
- `git status --short` before staging: `?? console/docs/research/round28-2026-12.md` and untracked `console/p3/`; this proof is under the ignored `console/docs/proof/` directory and is added with `git add -f`.

No `npm test`, `npm run lint` or `security:scan` was run for this docs-only change; none is claimed as run in this proof.
