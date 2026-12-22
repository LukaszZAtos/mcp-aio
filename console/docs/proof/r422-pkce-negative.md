# R422 (T150): negative PKCE authorization request checks

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version `0.1.75` (measured by `check:facts`; not bumped). No publish, tag or force push. Round-38 item T150 maps to R422 in the task table. The change adds negative PKCE authorization request checks from conformance PR #641; no product code changed, no defect was found; 390 tools in 52 groups, 88 suites, 20 hosts, 7 profiles, setup defaults, thresholds and prefix hashes stay unchanged.

## 1. Sources checked (read 2026-12-21)

| Source | Date | What it documents |
| --- | --- | --- |
| [conformance PR #641](https://github.com/modelcontextprotocol/conformance/pull/641) | opened 2026-12-19, updated 2026-12-19 | Adds negative PKCE authorization request checks to the authorization-code-grant scenario: missing `code_challenge` must return an error with no code; an unsupported `code_challenge_method` must return `invalid_request`; the error carries `error_description` or `error_uri`. |
| [conformance 0.2.0](https://github.com/modelcontextprotocol/conformance/releases/tag/v0.2.0) | 2026-12-17 | Pinned conformance baseline; the PR #641 checks are not in 0.2.0 and the pinned baseline stays one entry. |
| [OAuth 2.1 / MCP authorization guidance](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) | 2026-07-28 | PKCE S256 requirements for the authorization request. |
| Repo `console/docs/oauth-conformance.md` | read 2026-12-21 | Existing 11-row OAuth conformance checklist and the R245/R267 evidence; negative PKCE request cases were not in one place. |

## 2. Changes shipped

- `console/tests/oauth-discovery.test.ts`: inside `runOAuthConformanceSuite` (existing suite, 88 suites stay 88), added the R422 negative PKCE block:
  - a request with no `code_challenge` and `code_challenge_method=S256` redirects to the registered redirect URI with `error=invalid_request`, no `code`, a readable `error_description` naming `code_challenge`, preserved `state`, exactly one `iss` equal to the issuer and `Cache-Control: no-store`;
  - missing `code_challenge_method`, `plain`, `x-conformance-unsupported` and a short `code_challenge` value return `invalid_request` with no code, a description or error URI, preserved state, the same redirect target and one `iss`;
  - a valid S256 request still answers 200 and renders the operator sign-in page (positive control).
- `console/docs/oauth-conformance.md`: added the dated `Negative PKCE authorization request checks (R422 / T150)` section with the check table and the result that no product change was needed.
- `console/docs/research/round38-2026-12.md`: round 38 research note with T150–T159 / R422–R431, scores, classes, decision-only items and dated sources.
- `console/docs/continuous-improvement-tasks.json`: round 38 added; T150 / R422 marked landed; T151–T156 planned; T157–T159 owner decisions out of the build queue.
- `console/CHANGELOG.md`: R422 / T150 entry under Unreleased (version stays 0.1.75).
- `console/docs/proof-security/dependency-scan.md`: `npm run security:scan` reports `high=0 medium=113 files=386 packages=393 poisoningBlocking=0` on this tree; the generated report stayed unchanged.

## 3. Local checks

Focused check on 2026-12-21:

- `cd console && ./node_modules/.bin/tsx tests/oauth-discovery.test.ts` -> exit 0; all suites printed PASS, including `PASS OAuth 2026-07-28 conformance: RFC 9207 iss matrix, RFC 8707 audience on all token paths, CIMD-first and DCR fallback` with the new negative PKCE block.

Full gates on 2026-12-21 on the pre-rebase tree `88ede1f0` (tree after all edits):

- `cd console && npm test` -> exit 0 (`NPM_TEST_EXIT:0`; all suites passed, including the new negative PKCE block in `oauth-discovery.test.ts`).
- `cd console && npm run lint` -> exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (29 files, 171 relative and repository links, 59 anchors, every link resolves, every number matches the registry).
- `npm run check:facts` -> exit 0 (`facts match: 0.1.75 with 390 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles`).
- `cd console && npm run verify:generated` -> exit 0 (`PASS verify:generated: 12/12 artifacts fresh`).
- `cd console && npm run security:scan` -> exit 0 (`security:scan high=0 medium=113 files=386 packages=393 ... surfacePin=match surfaceManifest=match`).

Rebase: `git pull --rebase origin main` moved the base to `36635ac2` (upstream R417 CI proof, R418 Claude guidance and skill clean-install proof). On the rebased tree I reran the focused `oauth-discovery.test.ts` suite (exit 0), `verify:docs` (exit 0), `check:facts` (exit 0), `verify:generated` (12/12 fresh), `lint` (exit 0) and `security:scan` (high=0); the queue JSON conflict was resolved by keeping the upstream round 37 updates (T146/R418 landed, PR #521 date 2026-12-20) and appending round 38.

## 4. CI

Push to `main` started [ci.yml run 50821218868](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50821218868)
for commit `c6d23f43` (event `push`, created 2026-12-21T14:22:22Z).
Result: **success**, all **23/23 jobs completed with success**, 0 failed.
No manual `workflow_dispatch` was needed. No deploy workflow or site was
changed.
