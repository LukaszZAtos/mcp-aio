# Medium security-scan triage (R311) — proof

Date: 2026-12-19. Baseline: `main` at `80c01f72` (R307), then rebased onto `114d388e` (R310/R312). Product version unchanged:
`0.1.72`, 382 tools in 52 groups, 88 suites, 7 client profiles. No rule
weakening, no ignore entry, no scan-surface change, no pinned-manifest change,
no version bump. `runtime.ts` error shapes, the transport gate, git confinement,
the conformance baseline, the 675 ms startup gate, prefix hashes and frozen
probes were not touched.

## 1. Machine-readable dump

`console/scripts/dependency-scan.mts` had no JSON flag. Added `--json`:

```
cd console && npx tsx console/scripts/dependency-scan.mts --json
# or: npm run --silent security:scan -- --json
```

It prints `{ summary, high, medium }` and does not write the report. Each
finding has `severity`, `rule`, `file`, `lines`, `location`, `message`.
The default run and `console/docs/proof-security/dependency-scan.md` are unchanged.

Baseline dump (before the fixes):

```
summary { high: 0, medium: 88, files: 323, packages: 391,
          directDependencies: 18, devDependencies: 13,
          lockfilePackages: 391, packagesWithIntegrity: 385,
          sourceLines: 176236 }
medium  { child-process-use: 38, dependency-install-script: 4,
          plain-http-url: 44, vm-sandbox-use: 2 }
```

The scanner counts finding objects: one per rule and file (or lockfile
package), with all matching lines listed in `lines`. It is a surface rule, not a
proof of a defect. The 88 baseline findings were grouped by rule and cause and
judged from the code at each cited location. After the rebase onto `114d388e`,
upstream added `console/scripts/coldstart-profile.mts` (R306), which adds 2 findings
(`child-process-use` at line 43 for fixed-argv spawn, and `plain-http-url` at
lines 401/580 for loopback `http://127.0.0.1:${port}` profiler URLs). Both were
read and accepted as local-profiler risk, bringing the current total to 90
(`child-process-use` 39, `dependency-install-script` 4, `plain-http-url` 45,
`vm-sandbox-use` 2; files 325). They are included in the table and groups
below.

## 2. Triage table

Counts are finding objects; they sum to 90. `bed6fcb8` is the R311 code/triage
commit after the rebase (this proof is committed immediately after it).

| Rule | Count | Verdict | Action and reason | Commit |
| --- | --- | --- | --- | --- |
| `child-process-use` | 24 | acceptable risk | Operational scripts (23 files, including upstream `console/scripts/coldstart-profile.mts`) and `console/server.ts` run fixed local argv with shell off; no untrusted agent input reaches them. Change condition: a script accepts untrusted input in argv, adds `shell: true`, or interpolates external data. | `bed6fcb8` |
| `child-process-use` | 11 | acceptable risk | Server adapters use `spawn`/`execFile` with argv arrays and shell off for fixed or validated commands. Change condition: agent-controlled argv with shell, or `shell: true`. | `bed6fcb8` |
| `child-process-use` | 2 | acceptable risk | Shell is by design, behind existing controls: `console/agent-env-mcp-server/src/runtime/processes.ts` uses `bash -lc` with `checkCommand`, scrubbed env, cwd restriction and `process_start` policy `require_approval`; `console/agent-env-mcp-server/src/sandbox/runner.ts` uses a shell only inside the approval-gated console/agent-env-mcp-server/src/sandbox/container with network none/bridge, `--cap-drop ALL`, `no-new-privileges`, read-only and resource limits. Change condition: remove the approval gate or `checkCommand`, or loosen the sandbox flags. | `bed6fcb8` |
| `child-process-use` | 1 | **real defect (fixed)** | `console/agent-env-mcp-server/src/eval/runner.ts`: golden task command (agent-saveable data) went to `/bin/sh -c` with host env. Now parsed to argv without a shell, shell syntax refused, `shell: false`, secret-scrubbed env. Test: `console/tests/self-improvement.test.ts`. | `bed6fcb8` |
| `child-process-use` | 1 | **real defect (fixed)** | `console/agent-env-mcp-server/src/test/runner.ts`: Windows `.cmd`/`.bat` runner used `shell: true` with agent `filter`/rerun names. Now rejects cmd.exe metacharacters before spawn when the shell is needed. Test: `console/tests/self-improvement.test.ts`. | `bed6fcb8` |
| `dependency-install-script` | 4 | acceptable risk | `@google/genai` 2.32.0, `esbuild` 0.28.2, `fsevents` 2.3.3 (optional darwin), `protobufjs` 7.6.6: all are registry packages with integrity hashes in `package-lock.json` (v3), and CI installs from the lockfile. Change condition: a new dependency with an install script, a missing integrity hash, a non-registry source, an unpinned install, or a reviewed script that is malicious. | `bed6fcb8` |
| `plain-http-url` | 10 | acceptable risk | Server-side loopback/proxy/default URLs: `console/agent-env-mcp-server/src/apps/manager.ts` (`publicHost` defaults to `127.0.0.1`), `console/agent-env-mcp-server/src/browser/cdp.ts` (local CDP), `config.ts`, `doctor.ts`, `console/agent-env-mcp-server/src/lib/otel.ts` (default local OTLP `127.0.0.1:4318`), `console/agent-env-mcp-server/src/sandbox/egress.ts` (per-run local proxy with Basic token), `console/agent-env-mcp-server/src/sandbox/runner.ts` (loopback proxy env), `console/agent-env-mcp-server/src/store/agent-coordination-hub.ts` (localhost defaults), `console/agent-env-mcp-server/src/store/sandboxes.ts` (dead proxy blocker `127.0.0.1:0`), `console/agent-env-mcp-server/src/ui/server.ts`. No external plaintext traffic. Change condition: a non-loopback target is used without TLS, especially `console/agent-env-mcp-server/src/apps/manager.ts` with a public non-loopback `publicHost` and no TLS terminator. | `bed6fcb8` |
| `plain-http-url` | 32 | acceptable risk | Dev/test/proof scripts (including upstream `console/scripts/coldstart-profile.mts`) use local loopback URLs (`127.0.0.1` or `localhost`) for the local server, browser CDP, UI checks or audits; they are not shipped runtime code and do not carry user secrets to a remote host. Change condition: a script is pointed at a non-loopback host or accepts an untrusted URL. | `bed6fcb8` |
| `plain-http-url` | 1 | acceptable risk | `console/scripts/verify-sandbox-container.ts:294`: `http://example.com` is the blocked target inside the sandbox-isolation test; the test expects the network block. Change condition: it becomes a real outbound call from the host. | `bed6fcb8` |
| `plain-http-url` | 1 | false positive | `console/scripts/agent-ux-control.mts:177`: `http://www.w3.org/2000/svg` is an SVG XML namespace identifier, not a network URL. | `bed6fcb8` |
| `plain-http-url` | 1 | false positive | `console/agent-env-mcp-server/src/store/dojo-multimodal-drift.ts:218`: same SVG XML namespace identifier. | `bed6fcb8` |
| `vm-sandbox-use` | 1 | **real defect (fixed)** | `console/agent-env-mcp-server/src/store/sandboxes.ts` (`sandbox_vm_eval`): host `JSON`/`Math`/`Date`/`console`/`input` objects in `node:vm` allowed an obfuscated `JSON.constructor.constructor(...)` escape to host `process`. Now uses `vm.constants.DONT_CONTEXTIFY`, context-local `console`/`input`, no host objects/functions and a string-only state reader. Static escape check kept. Test: `console/tests/self-improvement.test.ts`. | `bed6fcb8` |
| `vm-sandbox-use` | 1 | **real defect (fixed)** | `console/agent-env-mcp-server/src/tools/gateway.ts` (`code_mode_exec`): the same host-object escape reached host `process`. Now uses `vm.constants.DONT_CONTEXTIFY`, context-local `mcp`/`console`, and a null-prototype callable proxy that exchanges only JSON text (requests, results, errors, logs). Test: `console/tests/self-improvement.test.ts`. | `bed6fcb8` |

Totals: 4 real defects (4 finding objects) fixed; 84 accepted risks; 2 false
positives.

## 3. Group membership and code reasons

### `child-process-use` (39)

- **Operational scripts + `console/server.ts` (24):** `console/scripts/coldstart-profile.mts`
  (R306 profiler: spawns the built server with fixed Node flags and a temporary
  home; local measurement only, no agent input),
  plus: `console/scripts/agent-ux-eval.mts`,
  `console/scripts/agent-ux-r221-blind.mts`, `console/scripts/agent-ux-results.mts`,
  `console/scripts/auth-extension-evidence.mts`, `console/scripts/axe-scan.mts`,
  `console/scripts/bench-server.mts`, `console/scripts/code-mode-eval.mts`,
  `console/scripts/context-cost-ci.mts`, `console/scripts/i18n-de-audit.mts`,
  `console/scripts/i18n-es-audit.mts`, `console/scripts/i18n-fr-audit.mts`,
  `console/scripts/i18n-uk-audit.mts`, `console/scripts/i18n-widths.mts`,
  `console/scripts/mcp-conformance-audit.mts`, `console/scripts/memory-load.mts`,
  `console/scripts/p8-ui-proof.mts`, `console/scripts/real-model-eval.mts`,
  `console/scripts/sweep-identity-preflight.mts`, `console/scripts/task-cost-eval.mts`,
  `console/scripts/trace-ui-proof.mts`, `console/scripts/ui-density.mts`,
  `console/scripts/verify-sandbox-container.ts`, and `console/server.ts`. They launch local
  Node/CLI tooling with fixed argument arrays and `shell: false` (or fixed
  command strings passed to a program, not to a shell); no agent-supplied
  command reaches a shell. `console/server.ts` starts the built server with node argv.
- **Fixed-argv server adapters (11)**: `console/agent-env-mcp-server/src/browser/cdp.ts`, `console/agent-env-mcp-server/src/browser/engine.ts`,
  `console/agent-env-mcp-server/src/cloudflare/pages.ts`, `console/agent-env-mcp-server/src/deploy/deployment.ts`, `console/agent-env-mcp-server/src/env/toolchain.ts`,
  `console/agent-env-mcp-server/src/git/pull-request.ts`, `console/agent-env-mcp-server/src/git/service.ts`, `console/agent-env-mcp-server/src/lib/docker.ts`,
  `setup-installer.ts`, `console/agent-env-mcp-server/src/store/sandboxes.ts`, `console/agent-env-mcp-server/src/tools/verification.ts`. They use
  `execFile`/`spawn` with argv arrays, `shell: false`; arguments are fixed
  subcommands/flags or validated values, not raw user command lines.
- **Gated shell (2)**: `console/agent-env-mcp-server/src/runtime/processes.ts` is the agent `process_start`
  path; `process_start` is covered by policy `pol_processes` with
  `require_approval`, the command passes `checkCommand`, uses a minimal child
  env and cwd restriction. `console/agent-env-mcp-server/src/sandbox/runner.ts` uses a shell only to run the
  sandbox wrapper/container command; `sandbox_exec` requires consent and the
  wrapper applies container flags (`--network none` or bridge with egress
  proxy, `--cap-drop ALL`, `--security-opt no-new-privileges`, `--read-only`,
  `--pids-limit`, memory limit). These risks are accepted because the approval
  gate and sandbox flags are the boundary; removing either changes the verdict.
- **Real defects fixed (2)**: `console/agent-env-mcp-server/src/eval/runner.ts` and `console/agent-env-mcp-server/src/test/runner.ts` are detailed
  in section 4.

### `dependency-install-script` (4)

All four packages are resolved from the registry in `package-lock.json` v3
with an integrity hash; the root install is lockfile-driven (`npm ci` in CI).
They are build-time or optional-platform scripts, not runtime agent input.
Accepted risk with the change condition stated in the table.

### `plain-http-url` (45)

- **Server loopback/proxy/defaults (10)**: `console/agent-env-mcp-server/src/apps/manager.ts` (lines 51, 85,
  `http://${publicHost}:${port}`; `publicHost` defaults to `127.0.0.1` and is
  configured by `AGENT_ENV_PUBLIC_HOST`), `console/agent-env-mcp-server/src/browser/cdp.ts:428` (local CDP),
  `config.ts:450` (loopback default), `doctor.ts:419` (local health checks),
  `console/agent-env-mcp-server/src/lib/otel.ts:72,80,87` (default local OTLP `127.0.0.1:4318`),
  `console/agent-env-mcp-server/src/sandbox/egress.ts:160` (per-run sandbox proxy with Basic auth token on the
  sandbox bridge), `console/agent-env-mcp-server/src/sandbox/runner.ts:283-286` (loopback proxy env for
  isolated sandboxes), `console/agent-env-mcp-server/src/store/agent-coordination-hub.ts` (lines
  3230, 5344, 8018, 14414, localhost defaults/seeds),
  `console/agent-env-mcp-server/src/store/sandboxes.ts:142-145` (dead proxy blocker `127.0.0.1:0`) and
  `console/agent-env-mcp-server/src/ui/server.ts:62` (local UI bind). None send secrets over a remote plaintext
  link. `console/agent-env-mcp-server/src/apps/manager.ts` is the one to revisit if `publicHost` is set to a
  non-loopback address without a TLS terminator.
- **Local/test/proof scripts (32)**: `console/scripts/agent-control-audit.mts`,
  `agent-ux-bench.mts`, `agent-ux-eval.mts`, `agent-ux-r221-blind.mts`,
  `agent-ux-results.mts`, `agent-ux-snapshot.mts`,
  `auth-extension-evidence.mts`, `axe-scan.mts`, `bench-server.mts`,
  `code-mode-eval.mts`, `context-cost-check.mts`, `distribution-proof.mts`,
  `docs-contract-proof.mts`, `i18n-de-audit.mts`, `i18n-es-audit.mts`,
  `i18n-fr-audit.mts`, `i18n-render.mts`, `i18n-uk-audit.mts`,
  `i18n-widths.mts`, `lang-audit.mts`, `mcp-conformance-audit.mts`,
  `memory-load.mts`, `p8-ui-proof.mts`, `protocol-proof.mts`,
  `real-model-eval.mts`, `store-quarantine-audit.mts`,
  `sweep-identity-preflight.mts`, `task-cost-eval.mts`, `trace-ui-proof.mts`,
  `ui-density.mts`, `verify-test-tools.mjs`, and upstream
  `console/scripts/coldstart-profile.mts` (lines 401/580: `http://127.0.0.1:${port}`
  for the cold/warm profiler). They target local loopback test servers or
  browser CDP on the same machine.
- **Isolation fixture (1)**: `console/scripts/verify-sandbox-container.ts:294` uses
  `http://example.com` as the URL that the isolated sandbox must fail to
  reach; it is a negative test, not a host request.
- **False positives (2)**: `console/scripts/agent-ux-control.mts:177` and
  `console/agent-env-mcp-server/src/store/dojo-multimodal-drift.ts:218` are XML namespace strings for SVG
  (`http://www.w3.org/2000/svg`), not network URLs.

### `vm-sandbox-use` (2)

Both `sandbox_vm_eval` (`console/agent-env-mcp-server/src/store/sandboxes.ts`) and `code_mode_exec`
(`console/agent-env-mcp-server/src/tools/gateway.ts`) claimed a zero-I/O sandbox but put host objects or host
functions in the context. On Node v24.22.1,
`JSON.constructor.constructor("return typeof process")()` (or an obfuscated
`JSON[K][K]`) returned host `process`; the static regex only blocked
literal `constructor.constructor` and `__proto__`. The rule still matches the
files because `node:vm` remains the mechanism, but the escape class is fixed.

## 4. Fixed defects and behaviour changes

1. **`console/agent-env-mcp-server/src/eval/runner.ts` — golden command executed through a shell.**
   `golden_task_save` lets an agent save a task command; `eval_run` runs it by
   default under the read-only allow policy. The old code used
   `spawn('/bin/sh', ['-c', command], { env: { ...process.env, CI: '1' } })`.
   New code:
   - `parseGoldenCommand()` parses one program and argv, supports single and
     double quotes and backslash escapes, and rejects shell control syntax
     (`| & ; < > ( ) $ \``), newlines, NUL, unclosed quotes and trailing
     escapes.
   - Spawn uses `shell: false` with the parsed argv array.
   - Child env is built by `buildScrubbedSandboxEnv(..., { scrubHostEnv: false,
     networkPolicy: 'loopback-only' })`, keeping host `HOME`/`USERPROFILE` and
     writable temp paths (`TMPDIR`/`TEMP`/`TMP`) but stripping secret-named
     variables.
   - Rejected commands return `passed: false` with detail
     `command rejected: <reason>` and never spawn.
   **Behaviour change:** golden tasks that relied on a shell pipe, redirection,
   `&&`, `;`, variable expansion, backticks or globbing are now rejected;
   split them into separate tasks or use an explicit sandbox tool. Host secret
   env keys no longer reach golden commands.

2. **`console/agent-env-mcp-server/src/test/runner.ts` — Windows `.cmd`/`.bat` shell metacharacters.**
   On Windows `runChild` sets `shell: true` for `.cmd`/`.bat` runners, and an
   agent `filter` (or `test_rerun_failed` name) can become an argv element.
   Added `hasWindowsShellMetacharacter()` and a pre-spawn refusal when
   `needsShell` is true and any argument contains `& | < > ^ % ! " ( )` or
   CR/LF. The refusal returns `spawnError` with a clear message.
   **Behaviour change:** Windows test filters containing cmd.exe
   metacharacters are rejected instead of passed to cmd.exe. Normal filters
   such as `console/tests/self-improvement.test.ts` and `--grep=alpha beta` are unchanged.

3. **`console/agent-env-mcp-server/src/store/sandboxes.ts` — `sandbox_vm_eval` host-object escape.**
   The context now uses `vm.constants.DONT_CONTEXTIFY` (no host object,
   function or intrinsic enters the realm), and bootstraps `console` and
   `input` inside the context from one JSON string. Logs/errors are read back
   through a context function that returns a JSON string primitive; host code
   never passes host objects in. `codeGeneration: { strings: false, wasm:
   false }` and the static escape check remain.
   Existing behaviour kept: `input` frozen, console log levels and 200-entry
   limit, return value/JSON serialization, timeout and blocked statuses.
   **Behaviour change:** the script sees context-realm standard intrinsics
   rather than host intrinsics; scripts that relied on host-specific object
   identity or host globals do not get them.

4. **`console/agent-env-mcp-server/src/tools/gateway.ts` — `code_mode_exec` host-object escape.**
   The context now uses `vm.constants.DONT_CONTEXTIFY`; `mcp` and `console`
   are created inside the context. The host bridge is a callable proxy with
   `null` prototype and no readable properties; requests, results, errors and
   log lines cross only as JSON text (results/errors via a context callback
   receiving string primitives). Host promises, result objects and errors do
   not enter the context. `mcp.call`, `mcp.callProjected`, `mcp.search`,
   policy/approval gates, call budget, timeout, log redaction and 50-line log
   limit keep their shape.
   **Behaviour change:** `URL` and `URLSearchParams` are no longer injected
   (they are not ECMAScript intrinsics and would require a host constructor);
   scripts that used them must parse URLs with plain string logic or call a
   tool through `mcp.call`. Standard JS intrinsics come from the context realm.

## 5. Regression tests

Added to the existing `console/tests/self-improvement.test.ts` (88 suites stay
88), all without a network call:

- `parseGoldenCommand` accepts quoted `node -e` commands and refuses `;`, `&&`,
  `|`, backticks, `$` expansion and unclosed quotes.
- `runGoldenTasks` rejects an injected attempt with `;` and does not create the
  marker file; a secret-named env var (`GOLDEN_TEST_TOKEN`) is absent in the
  child (`console.log(... || 'absent')` passes).
- `hasWindowsShellMetacharacter` accepts `console/tests/self-improvement.test.ts` and
  `--grep=alpha beta`, and refuses `& | < > ^ % ! " ( )`.
- `sandbox_vm_eval` with an obfuscated `JSON[K][K]('return typeof pro'+'cess')`
  does not succeed, does not print `leak object`, and fails with
  `Code generation from strings disallowed`.
- `code_mode_exec` with an obfuscated `this[C][C]('return typeof '+P)` fails
  with `Code generation from strings disallowed`; the existing positive Code
  Mode chaining test and the existing `CODE_MODE_POLICY_BLOCKED` test still
  pass.

## 6. Gates

Run from the repository checkout after the fixes:

| Gate | Result |
| --- | --- |
| `cd console && npm run lint` | pass (`tsc --noEmit`, exit 0) |
| `MCP_AIO_DIR=. node console/scripts/check-facts.mjs` | pass: 0.1.72, 382 tools / 52 groups, 88 suites, 7 profiles |
| `cd agent-env-mcp-server && npm run verify:docs` | pass: links, numbers and versions match |
| `cd console && npm test` | pass (exit 0; all suites, including the new R311 tests in `console/tests/self-improvement.test.ts`) |
| `cd console && npm run security:scan` | pass: `high=0 medium=90 files=325 packages=391`; surface pin and manifest match; report regenerated |

The report summary after the fixes and the rebase: `high=0 medium=90 files=325
packages=391` (the rules are file-level import/pattern checks;
`node:child_process` and `node:vm` remain in the fixed files, so the medium
count does not drop).

## 7. What is left

- New count: **0 high, 90 medium** (88 baseline groups plus 2 upstream
  `coldstart-profile.mts` groups; same file-level rule matches).
- **4 real defects** found and fixed: 2 `child-process-use` and 2
  `vm-sandbox-use`.
- **84 accepted risks** with reasons and change conditions in section 2, and
  **2 false positives**. No open high finding. The medium rules still match the
  same files because the APIs remain in use under the controls described above.
