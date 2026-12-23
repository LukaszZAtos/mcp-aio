# Security scan and medium-finding triage

`cd console && npm run security:scan` runs `console/scripts/dependency-scan.mts`.
It checks `console/package.json` and `console/package-lock.json` (registry
sources, integrity hashes, install scripts) and scans `console/server.ts`,
`console/agent-env-mcp-server/src` and `console/scripts` for risk patterns. It
writes `console/docs/proof-security/dependency-scan.md` and fails on a **high**
finding. Medium findings do not fail the gate. The CI job `security-scan`
regenerates the report and checks that the committed copy matches.

Current report: `high=0 medium=116 files=406 packages=394`. The medium findings
are file-level rule matches, not 116 proven defects. The current triage is in
`console/docs/proof/r432-security-medium-triage.md`; the earlier R311 baseline is
`console/docs/proof-security/medium-triage-2026-12.md`. R432 started at 113;
the final rebase added one upstream R428 file (`memory-paths.ts`, accepted
fixed-argv `git` use), for 114 total. That is 24 more than R311: 13 new scripts,
9 new local-script URLs, `console/agent-env-mcp-server/src/container-doctor.ts`
and `console/agent-env-mcp-server/src/lib/memory-paths.ts`. Later rounds added
two more matched files (including local loopback proof scripts), for 116 in 406 source files.

## Protections

### Git config risk report in git_status (R463 / T188)

`git_status` now includes an always-on, read-only `repoConfigRisk` block. It
reads the workspace repository's `.git/config`, `.gitmodules`, root
`.gitattributes` (only to match filter or diff drivers named in config) and
executable `.git/hooks/` file names, and reports keys that can run commands or
point at an unexpected helper: `core.fsmonitor`, `core.sshCommand`, `core.pager`,
`core.editor`, `core.hooksPath`, `core.attributesFile`, shell `alias.*`
(`!` escapes), `include.path` and `includeIf.*.path` (reported, not followed),
`url.*.insteadOf` and `url.*.pushInsteadOf`, `credential.helper`,
`filter.*.clean`, `filter.*.smudge`, `filter.*.process`, `diff.*.textconv`,
`diff.*.command`, `diff.external`, `gpg.program`, `lfs.*` helpers,
`remote.*.url`/`pushurl` with `ext::`, shell submodule updates,
`submodule.*.url` with `ext::` or embedded credentials, `merge.*.driver`,
`mergetool.*.cmd`, `safe.directory` and present hook files. Each finding has
`file`, `line`, `key`, a masked `value` and a short `risk` line.

The report is local and read-only: it makes no network call, writes no file,
does not run any reported command, and never executes Git config commands. It
does not follow `include` paths. Values are shown, but token-like values and
credential-bearing keys or URLs are masked before they enter the report; a
credential is never printed. The report is capped at 40 findings, 160 characters
per key or value, 2,000 scanned config entries and 512 KiB per file; when a cap
is hit, `truncated` is `true` and `truncatedReason` says what was cut.
`reportOnly: true`, `writes: false`, `executes: false` and `fixes: false` state
the contract, and the tool description says it reports and does not fix. A
clean repository has `findings: []` and no false alarms.

Proof: `console/docs/proof/r463-git-config-guard.md`.

### Local secret scan (R464 / T189)

`secret_scan` scans inline text, a workspace or sandbox file or directory, or the added lines of the staged Git diff for common credential formats. It uses one shared local rule set (Google, Anthropic, OpenAI/provider, GitHub, AWS, Slack, private-key PEM, database URI with password and MCP-AIO bearer tokens) and returns only `rule`, `kind`, `severity`, `line`, `file` and a masked `redactedMatch`; the full secret value is never printed. It reads only inside the allowed workspace or sandbox root, rejects symlink paths and skips symlink entries, `.git`, `node_modules` and binary or oversized files, caps findings, files and bytes, makes no network call and changes no file. Findings are untrusted data and the local rules do not catch every secret type. Hidden extended QA tools use the same shared rules. Proof: `console/docs/proof/r464-secret-scan.md`.

### Static code health hints (R465 / T190)

`symbol_trace` and `code_impact` are read-only local static hints in the `files` group: `symbol_trace` lists definitions, imports, exports and references with confidence, and `code_impact` ranks dependent files and exported symbols with deterministic reasons and low-confidence marks. They never write workspace files, run builds or execute code; both carry explicit coverage limits (dynamic imports and string-built paths are not seen), outputs are marked untrusted, and `code_impact` is cache-exempt because it reflects current working-tree changes. Details: `console/docs/code-intelligence.md`.

`code_health` is a read-only local static analyzer in the `files` group with four actions: `dead_code` (unreferenced exports and files), `duplication` (duplicate functions and blocks), `cycles` (import cycles found with Tarjan's algorithm) and `complexity` (cyclomatic complexity above threshold 8). It reuses the existing static TypeScript, JavaScript and Python parser without a language server or new dependency, accepts an optional `changedSince` Git ref (findings are filtered to files changed since that ref) and `maxFindings` 1-200 (default 50), and is bounded to 500 source files, 512 KiB per file, 4 MiB total and 200 findings; it skips `.git`, `node_modules`, build/cache directories, binary/oversized files and symlinks. Large output over 18,000 chars is stored in the artifact store and the inline response keeps 12 preview findings plus the artifact id and URI. Every finding has `hintOnly: true` and the output note states that results are static heuristics, can be false positives in dynamic code and never edit or delete code. The tool is cache-exempt in Context Guard, its results are parsed with the read-only registry annotations (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`) and output text is marked untrusted. The earlier hidden overlap `mcp_booster_blast_radius` was retired into `code_impact`. Proof: `console/docs/proof/r465-code-health.md`.

### Local OpenAPI contract checks (T192 / R468)

`http_request` accepts optional `openapiPath` (a workspace-relative JSON OpenAPI 3.0.x or 3.1.x file), `operationId`, `validateResponse` and `dryRun`. The local validator reuses no new dependency: it resolves and validates path/query/header parameters and JSON request bodies before sending, rejects an invalid request without making an HTTP call, and with `validateResponse: true` checks the response status, Content-Type and JSON body schema. `dryRun: true` runs the same request validation and returns a preview without sending. The OpenAPI file is resolved inside the workspace with the symlink-refusing path guard, capped at 512 KiB, and must be JSON (YAML is not supported in phase 1). Supported schema keywords are a bounded JSON Schema subset; unsupported keywords such as `format` return status `unsupported` instead of a false pass, and mismatches are capped at 50 with an exact location, path and keyword. The existing SSRF guard, timeout, secret placeholder resolution and output scrubbing still apply to real sends; the OpenAPI file and validation need no network call and write no file. Proof: `console/docs/proof/r468-openapi-validation.md`.

### Check package names before install (R458 / T183)

`package_verify` is a read-only guard an agent runs before it installs
something, so an invented package name stops before it reaches a shell. It
accepts 1-10 package names, `ecosystem: "npm"` or `"pypi"`, and an optional
expected `version` (three flat parameters). The registry host is a fixed
allowlist: `https://registry.npmjs.org/<name>` for npm and
`https://pypi.org/pypi/<name>/json` for PyPI; no caller-supplied URL is accepted.
Each lookup uses the existing `fetchGuarded` SSRF guard with DNS pinning,
HTTPS/443 enforcement, no redirects, a 5 MiB metadata cap and the existing
`AGENT_ENV_FETCH_TIMEOUT_MS` timeout. Results are cached for 5 minutes (errors
for 30 seconds), so a repeated call does not hammer the registry.

Per name the tool returns `exists` (`true`, `false`, or `null` when
unverified), latest version, publish age of the latest version, licence and
repository URL when the registry provides them, and for a missing name the
closest real package from the same registry. When a package exists but its
metadata publishes neither a repository nor a licence, the entry carries a
`warnings` message (`PACKAGE_PROVENANCE_WARNING`) explaining that the registry
gives no publisher provenance. This is report-only and never blocks or changes
`status`; the reason is the 99-server audit finding that package names and
missing provenance are a real supply-chain weakness, but an existence check
must not become a policy gate on its own. It never installs, writes or refuses
on its own: the result says `installs: false`, `writes: false`, `refuses: false`,
`policyGateDecides: true`, and the policy gate decides what may run.

Example check before install:

```json
{
  "packages": ["lodash", "loadsh"],
  "ecosystem": "npm",
  "version": "4.17.21"
}
```

The existing `lodash` entry reports `exists: true`, its latest version, publish
age and licence; `loadsh` reports `exists: false`, `status: "missing"` and a
near-match suggestion `lodash` from the npm registry. A different expected
version returns `versionMatch: false`, `versionStatus: "mismatch"` and a note
with both versions.

When the network is offline or blocked, the tool never returns a false
`exists: false` and never passes silently. Each name gets an actionable error
and `status: "unverified"`:

```json
{
  "name": "loadsh",
  "exists": null,
  "status": "unverified",
  "error": {
    "code": "REGISTRY_UNREACHABLE",
    "message": "Registry registry.npmjs.org could not be reached for \"loadsh\" (connection failed; transport details were omitted); the package name is unverified. Check network access and retry before installing.",
    "action": "Check network access, proxy or DNS/SSRF policy, then retry package_verify. Do not install the package or treat the name as missing until verification succeeds."
  }
}
```

The tool call stays report-only (`ok: false` means at least one name is
unverified); the top-level result states: `Reports only: never installs, writes
or refuses a package; the policy gate decides. Unverified means the registry
could not be reached: do not install or treat the name as missing.` Offline
tests are in `console/tests/execution-security.test.ts`; the real run is in
`console/docs/proof/r458-package-verify.md`.

## Host security: MCP Inspector advisory (read 2026-12-21)

[GHSA-pm8r-w6jq-59hg](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-pm8r-w6jq-59hg)
(Low, CVSS 2.6, CWE-664; published 2026-12-18) affects
`@modelcontextprotocol/inspector` <= 2.19.0. In the v2 MCP Apps viewer, a
synchronous `window.confirm` download approval can outlive the requesting view:
if the view starts navigating away while the dialog is open, accepting it can
execute the pending `ui/download-file` or HTTP(S) link opening for the departing
view. The issue is fixed in 2.20.0 (published 2026-12-18) by confirming in a
host modal bound to the requesting view, closing the dialog when the view
leaves and checking view liveness (#3334, #3335). **Inspector 2.20.0 or newer
is the minimum safe version.** Our own views expose no download-file, openLink
or navigation action (R415); this note changes no host count, host id, doctor
output or setup default.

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

Counts are finding objects (one per rule and file or lockfile package), total 114:
4 real defects already fixed in R311, 108 accepted risks and 2 false positives.
R432 re-checked current code and found no new open real defect.

| Group | Count | Verdict and why it stays | What would make it a real risk |
| --- | --- | --- | --- |
| `child-process-use` — operational scripts and `console/server.ts` | 37 | acceptable risk: local scripts (36) and `console/server.ts` launch Node/tsx/CLI tooling with fixed argv arrays and no shell; no agent input reaches a shell. `console/scripts/verify-sandbox-container.ts` only interpolates its own temporary `mkdtemp` path in local proof probes. | A script accepts untrusted argv, adds `shell: true`, or interpolates external data into a shell string. |
| `child-process-use` — fixed-argv server adapters | 12 | acceptable risk: browser, Cloudflare Pages, deploy, toolchain, git, Docker, installer, sandbox and verification adapters use `execFile`/`spawn` argv arrays with shell off and fixed or validated arguments; `console/agent-env-mcp-server/src/store/sandboxes.ts` guarded-shell only runs validated commands inside consent-gated sandbox cells; `console/agent-env-mcp-server/src/lib/memory-paths.ts` runs `git` with fixed argv, no shell, 3 s timeout and 4 MB maxBuffer. | Agent-controlled argv reaches `shell: true`, validation is removed, or the sandbox consent/approval gate is removed. |
| `child-process-use` — gated shell | 2 | acceptable risk: `console/agent-env-mcp-server/src/runtime/processes.ts` (`process_start`) has `pol_processes` `require_approval`, `checkCommand`, scrubbed env and cwd confinement; `console/agent-env-mcp-server/src/sandbox/runner.ts` (`sandbox_exec`) is consent/approval-gated with container flags and limits. | The approval/consent gate or `checkCommand` is removed, or container isolation flags/limits are loosened. |
| `child-process-use` — real defects fixed in R311 | 2 | real defect, fixed: `console/agent-env-mcp-server/src/eval/runner.ts` golden commands no longer use `/bin/sh -c`; `console/agent-env-mcp-server/src/test/runner.ts` rejects Windows cmd metacharacters when a shell is needed. Current code and offline tests in `console/tests/self-improvement.test.ts` pass. | The fix or its regression test is removed (`parseGoldenCommand`/`shell: false` or `hasWindowsShellMetacharacter`). |
| `dependency-install-script` — transitive lockfile packages | 4 | acceptable risk: `@google/genai` 2.32.0, `esbuild` 0.28.2, `fsevents` 2.3.3 (optional darwin) and `protobufjs` 7.6.6 are registry packages with integrity hashes in `console/package-lock.json` v3; CI installs from the lockfile. | A new lifecycle-script dependency, missing integrity hash, non-registry source, unpinned install, or a reviewed script becomes malicious. |
| `plain-http-url` — loopback/proxy/defaults and local scripts | 52 | acceptable risk: 11 server loopback/proxy/default URLs (`console/agent-env-mcp-server/src/apps/manager.ts` `publicHost` defaults to `127.0.0.1`, local CDP, config/doctor/container-doctor/otel defaults, sandbox proxy/dead blocker, hub local defaults, local UI bind) plus 41 local test/proof scripts targeting `127.0.0.1` or `localhost`. | A non-loopback target is used without TLS, especially `publicHost` or env overrides (`AGENT_ENV_DOCTOR_URL`, `AGENT_ENV_OTEL_ENDPOINT`, `AGENT_ENV_AUDIT_BASE`, `I18N_RENDER_BASE`) pointed at an untrusted remote; a script takes a non-loopback host or untrusted URL. |
| `plain-http-url` — sandbox isolation fixture | 1 | acceptable risk: `console/scripts/verify-sandbox-container.ts:300` uses `http://example.com` as the blocked target the isolated sandbox must fail to reach; it is a negative test, not a host request. | It becomes a real outbound call from the host or the test expects that target to be reachable. |
| `plain-http-url` — SVG namespace identifiers | 2 | false positive: `console/scripts/agent-ux-control.mts:177` and `console/agent-env-mcp-server/src/store/dojo-multimodal-drift.ts:218` are `http://www.w3.org/2000/svg` XML namespace strings, not network URLs. | The string is used as a fetch or network target. |
| `vm-sandbox-use` — real defects fixed in R311 | 2 | real defect, fixed: `console/agent-env-mcp-server/src/store/sandboxes.ts` (`sandbox_vm_eval`) and `console/agent-env-mcp-server/src/tools/gateway.ts` (`code_mode_exec`) use `vm.constants.DONT_CONTEXTIFY`, context-local globals and string-only bridges; obfuscated escape tests in `console/tests/self-improvement.test.ts` pass. | A host object or function enters the context, string code generation is re-enabled, or the escape test is removed. |

### Scan coverage and zero-finding groups

| Location | Findings | Note |
| --- | --- | --- |
| `console/server.ts` and `console/agent-env-mcp-server/src/` | 31 | 17 `child-process-use`, 12 `plain-http-url`, 2 `vm-sandbox-use` |
| `console/src/` | 0 | Outside `security:scan` scope; not a finding, not an accepted risk |
| `console/scripts/` (local scripts, test/proof fixtures) | 79 | 36 `child-process-use`, 43 `plain-http-url`; includes the `console/scripts/verify-sandbox-container.ts` network-isolation fixture |
| `console/tests/` and test fixtures | 0 | Not scanned by `security:scan`; no fixture is in the report, so nothing to re-investigate unless the scan surface changes |
| Generated or vendored files | 0 | Not scanned and no vendored dependency source in the repo; dependencies are handled through the lockfile row below |
| `console/package-lock.json` transitive dependencies | 4 | Four `dependency-install-script` packages; all other lockfile packages are registry/integrity checked by the scan |

Proof: `console/docs/proof/r432-security-medium-triage.md` (current) and
`console/docs/proof-security/medium-triage-2026-12.md` (R311 baseline).
