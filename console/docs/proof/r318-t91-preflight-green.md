# R318 / T91 — identity preflight green on known D29 gaps only (proof)

Date: **2026-12-19**. Scope: D32 option A (known-decision preflight policy).
No identity, version, npm publish, registry write, auth, tool, threshold or
conformance baseline change. Product stays 0.1.72 (382 tools in 52 groups,
88 test suites, 7 client profiles, 20 hosts, 6 languages); standalone package
stays 0.2.0. No D29 or D30 choice was made.

## What changed

- Added `console/scripts/sweep-identity-allowlist.mts`: one explicit six-entry
  allowlist, each entry with the owning decision id, plus the pure
  `evaluateDisagreements()` classifier.
- `console/scripts/sweep-identity-preflight.mts` uses the classifier. It exits
  **0** with a dated WARN list only when the disagreement set equals the
  allowlist exactly; a new field, a changed value or a fixed gap still in the
  allowlist exits **1** with a line naming the decision.
- `.github/workflows/ci.yml`: removed `continue-on-error: true` from the
  `Identity and sweep preflight` job, so the job blocks again.
- `console/tests/server-card.test.ts`: added the four allowlist cases below
  (existing suite, count stays 88).
- `console/docs/discovery-readiness.md` and `console/CHANGELOG.md` (under
  `## 0.1.72`) updated; `console/docs/proof-security/dependency-scan.md`
  refreshed by `npm run security:scan` after rebase onto R314 (327 files,
  177,831 lines; no new finding rule, only line shifts and the new script
  file).

## Allowlist table (`console/scripts/sweep-identity-allowlist.mts`)

| Field | Current value | Expected value | Decision |
| --- | --- | --- | --- |
| `standalone package version` | `0.2.0` | `0.1.72` | D29 |
| `standalone package mcpName` | `io.github.LukaszZAtos/agent-env-mcp-server` | `io.github.LukaszZAtos/agent-env` | D29 |
| `server.json name` | `io.github.LukaszZAtos/agent-env-mcp-server` | `io.github.LukaszZAtos/agent-env` | D29 |
| `server.json version` | `0.2.0` | `0.1.72` | D29 |
| `server.json packages[0].version` | `0.2.0` | `0.1.72` | D29 |
| `local /.well-known/mcp-registry-auth serverName` | `io.github/LukaszZAtos/agent-env-mcp-server` | `io.github.LukaszZAtos/agent-env` | D29 |

All six rows belong to D29. D30 (sweep auth and the remote query string) is
not a disagreement row: the preflight prints the 401 sweep answers and the
ineligible remote, and neither is in the allowlist.

## Four test cases (`console/tests/server-card.test.ts`)

| Case | Input | Expected | Result |
| --- | --- | --- | --- |
| Known pair passes | The exact six allowlisted disagreements | `ok: true`, 6 warnings, 0 failures | PASS |
| Changed value fails | Same six, `server.json version` value changed to `0.3.0` | `ok: false`, failure names D29 and `server.json version` | PASS |
| New field fails | Same six plus `site facts version` `9.9.9` vs `0.1.72` | `ok: false`, failure names the new field | PASS |
| Fixed pair still allowlisted fails | `standalone package version` removed (now agrees); allowlist entry remains | `ok: false`, stale failure names D29 and `standalone package version` | PASS |

## Gate results

- `npx tsx scripts/sweep-identity-preflight.mts` (from `console/`): exit **0**;
  dated output `Identity preflight WARN 2026-12-19: 6 known disagreement(s)
  allowlisted to open decisions (D32-A; no value changed)` and
  `Identity preflight: PASS 2026-12-19 with 6 known disagreement(s) pinned to
  D29 in scripts/sweep-identity-allowlist.mts.`
- `npx tsx tests/server-card.test.ts`: exit **0**; includes
  `PASS R318 T91 identity preflight allowlist: known pairs pass; changed value,
  new field and stale fixed pair fail`.
- `npm run lint`: exit **0**.
- `verify:docs` (`cd agent-env-mcp-server && npm run verify:docs`): exit **0**.
- `check:facts` (`MCP_AIO_DIR=. node scripts/check-facts.mjs`): exit **0**
  (`0.1.72 with 382 tools in 52 groups, 88 test suites, 7 client profiles`).
- `security:scan` (`cd console && npm run security:scan`): exit **0**
  (`high=0 medium=90 files=327 packages=391` after rebase onto R314; all 382
  tools / 6 skills, 0 blocking).
- `npm test` (from `console/`): exit **0**; all suites passed, including the
extended `server-card.test.ts`.

## Job state

The `Identity and sweep preflight` job **now blocks** again:
`continue-on-error: true` was removed after the check passed on the current
tree. The job runs the preflight on every push and pull request and fails on
any new field, changed value or stale allowlist entry.

## Exact list D29/D30 must settle to empty the allowlist

D29 must settle all six rows above (one identity/version line):

1. `agent-env-mcp-server/package.json` `version`: 0.2.0 → 0.1.72 (or move the
   card/console to 0.2.0).
2. `agent-env-mcp-server/package.json` `mcpName`:
   `io.github.LukaszZAtos/agent-env-mcp-server` →
   `io.github.LukaszZAtos/agent-env`.
3. `agent-env-mcp-server/server.json` `name`:
   `io.github.LukaszZAtos/agent-env-mcp-server` →
   `io.github.LukaszZAtos/agent-env`.
4. `agent-env-mcp-server/server.json` `version`: 0.2.0 → 0.1.72 (or move the
   card/console to 0.2.0).
5. `agent-env-mcp-server/server.json` `packages[0].version`: 0.2.0 → 0.1.72
   (or move the card/console to 0.2.0).
6. legacy `/.well-known/mcp-registry-auth` `serverName`
   (`MCP_REGISTRY_NAME`): `io.github/LukaszZAtos/agent-env-mcp-server` →
   `io.github.LukaszZAtos/agent-env`.

D30 does not own an allowlist row. It only owns the sweep output (401 answers
and the ineligible `?profile=gateway` remote), which stays a report, not a
disagreement. Once D29 is fixed, the preflight fails with stale-allowlist
lines that name D29 until all six entries are removed; then the allowlist is
empty and the job passes with no warnings.
