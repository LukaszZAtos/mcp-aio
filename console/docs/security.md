# Security scan and medium-finding triage

`cd console && npm run security:scan` runs `console/scripts/dependency-scan.mts`.
It checks `console/package.json` and `console/package-lock.json` (registry
sources, integrity hashes, install scripts) and scans `console/server.ts`,
`console/agent-env-mcp-server/src` and `console/scripts` for risk patterns. It
writes `console/docs/proof-security/dependency-scan.md` and fails on a **high**
finding. Medium findings do not fail the gate. The CI job `security-scan`
regenerates the report and checks that the committed copy matches.

Current report: `high=0 medium=90 files=325 packages=391` (88 baseline findings
plus 2 from upstream `console/scripts/coldstart-profile.mts`). The medium findings are
file-level rule matches, not 90 proven defects. Their triage is in
`console/docs/proof-security/medium-triage-2026-12.md`.

## How to triage a medium finding

1. **Dump the list in machine-readable form.** Run
   `cd console && npx tsx console/scripts/dependency-scan.mts --json` (or
   `npm run --silent security:scan -- --json`). The `--json` flag prints
   `summary`, `high` and `medium`; each finding has `severity`, `rule`, `file`,
   `lines`, `location` and `message`. It does not rewrite the report. The
   default run is unchanged.
2. **Read the code at the cited location.** Do not judge from the rule text.
   A `child-process-use` finding is one file that imports `node:child_process`,
   whatever it does with it. A `vm-sandbox-use` finding is one file with a
   `node:vm` context call. A `plain-http-url` finding can be a loopback URL, a
   local test fixture or an XML namespace string. A `dependency-install-script`
   finding is one lockfile package with a lifecycle script.
3. **Group by rule and by cause.** Count finding objects, not source lines. One
   file with several matching lines is one finding. Group causes that share the
   same code shape and the same trust boundary.
4. **Give each group one verdict.**
   - **real defect**: the cited code breaks a security property (untrusted input
     reaches a shell, a host object escapes a VM, a secret reaches a child).
   - **acceptable risk**: the code has a risk, but a control or trust boundary
     makes it acceptable now. Write the reason and the exact condition that
     would change the verdict.
   - **false positive**: the literal or call is not a risky use (for example an
     SVG `xmlns` string).
5. **Fix only real defects, with the smallest safe change.** Do not weaken a
   rule, add an ignore entry, change the scan surface or change the pinned
   manifest. Do not touch `runtime.ts` error shapes, the transport gate, git
   confinement, the conformance baseline, the 675 ms startup gate, prefix
   hashes or frozen probes. If a fix changes behaviour, say so in
   `console/CHANGELOG.md` and in the proof.
6. **Add a regression test** that fails if the fixed class returns, when it can
   run without a network call. Add it to an existing test file to keep the
   suite count and facts stable.
7. **Record the result** in a dated file under `console/docs/proof-security/` (for example `console/docs/proof-security/medium-triage-2026-12.md`)
   with a table of rule, count, verdict, action and commit, plus the reason and
   the change condition for every accepted risk. Re-run `npm run security:scan`
   and report the new counts. A file-level rule can still match after its
   defect is fixed: the medium count may stay the same while the defect is
   gone. Check the code and tests, not only the number.

## Current medium groups (December 2026)

| Rule | Count | Verdict |
| --- | --- | --- |
| `child-process-use` | 39 | 37 acceptable risk; 2 real defects fixed (`console/agent-env-mcp-server/src/eval/runner.ts`, `console/agent-env-mcp-server/src/test/runner.ts`) |
| `dependency-install-script` | 4 | acceptable risk (registry package, integrity present, lockfile) |
| `plain-http-url` | 45 | 43 acceptable risk (loopback/test/fixture); 2 false positives (SVG namespace) |
| `vm-sandbox-use` | 2 | 2 real defects fixed (`console/agent-env-mcp-server/src/store/sandboxes.ts`, `console/agent-env-mcp-server/src/tools/gateway.ts`) |

Proof: `console/docs/proof-security/medium-triage-2026-12.md`.
