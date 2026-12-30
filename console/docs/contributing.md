# Contributing to MCP-AIO

Read this page before you add a tool or a host, or change a number. The rules
below are enforced by workflows, scripts and tests in this repository. They
are listed here with the real command names and limits from those files, so
you can check your change before CI finds it.

The console version stays **0.1.76** unless a release decision says otherwise.
Put a new entry under `## Unreleased` (or the current version heading) in `console/CHANGELOG.md`. Do not change a
proof that records past numbers.

## 1. Add a tool

### Files

1. Put the handler in `console/agent-env-mcp-server/src/tools/<group>.ts`.
   Register it with `server.registerTool(name, {...}, handler)`. If you create
   a new file, import it and call its `register*Tools` function in
   `console/agent-env-mcp-server/src/runtime.ts`.
2. Add the tool name to `TOOL_GROUPS` in
   `console/agent-env-mcp-server/src/tools/env.ts`. Add its group to the
   profiles that must expose it in `MCP_CLIENT_PROFILES` in the same file.
   Some tools sit in more than one group; counts use distinct names (the full
   profile lists 399 tools in 53 groups). A new group needs a row in the catalogue
   table in `console/README.md`.

### Description template

Give the tool a short `title`, a short base `description` and `annotations`.
At registration, `surfaceDescriptionFor` in
`console/agent-env-mcp-server/src/lib/tool-surface.ts` builds the wire
description. The test `console/tests/tool-surface.test.ts` requires:

- 120–350 characters for every tool;
- `When to use: ... .`, `Returns: ... .` and `Side effects: ... .`;
- a named alternative tool (`use <tool>` or a documented sibling pair);
- a retry-safety sentence derived from the annotations.

Only the first sentence (up to 27 characters unless the tool is in
`CORE_OVERRIDES`) is kept from your base description. Add an override in
`tool-surface.ts` when the short wording must be exact.

Every tool needs all four boolean annotations: `readOnlyHint`,
`destructiveHint`, `idempotentHint`, `openWorldHint`. Every tool needs a
non-empty title. The 27 name-similar pairs in `DUPLICATE_PAIR_DECISIONS` must
name each other in both descriptions. A deprecated alias in
`DEPRECATED_ALIASES` must say “deprecated alias” and name the canonical tool.

The test `console/tests/tool-descriptions-scan.test.ts` also fails on hidden
characters, prompt-injection phrases, orders to call other tools, secret
patterns and names outside `[A-Za-z0-9_.-]{1,128}`.

### Parameters and `outputSchema`

- A tool has at most **8** top-level parameters. If your Zod schema has more,
  the runtime folds the excess into `options`; both the nested `options` form
  and the old flat arguments must work. `normalizeSurfaceArgs` lifts the
  nested fields before the handler runs.
- At least **40** tools must declare an `outputSchema`. The required tools are
  the keys of `STRUCTURED_TOOLS` in
  `console/agent-env-mcp-server/src/lib/output-schemas.ts` plus
  `SURFACE_OUTPUT_TOOLS` in `tool-surface.ts`. Add a shape to `OUTPUT_SHAPES`
  or `SURFACE_OUTPUT_SHAPES` and pass `outputSchemaFor('<name>')` at
  registration. Read-only tools without a schema get `readOnlyResultSchema`.

### Snapshot, generated files and proof

1. After an intentional `tools/list` change, refresh the snapshot from
   `console/`:

   ```sh
   npx tsx scripts/agent-ux-snapshot.mts --write
   ```

   This writes `console/docs/proof-agent-ux/tools-snapshot.json`. CI runs
   `npx tsx scripts/agent-ux-snapshot.mts` without `--write` and fails on any
   added, removed or changed tool. Refresh it only on purpose.
2. Refresh the other generated files for the new surface:

   ```sh
   npm run surface:pin
   npm run capability-map -- --write
   ```

   From the repository root, regenerate the site data and update
   `src/facts.ts` when the counts moved:

   ```sh
   MCP_AIO_DIR=. bun run check:facts --write
   ```

   Update the catalogue row and counts in `console/README.md`, the cost tables
   in `console/docs/tool-discovery.md` and the proof for your round.
3. Changing `tools/list` changes the prefix hashes. See section 4: the live
   check fails while the version stays 0.1.76. Do not edit the hash file to
   hide that. Plan the release decision for that change.
4.    Run `npm run verify:generated` first to confirm the generated files are
   fresh, then the focused checks and the full suite:


   ```sh
   npx tsx tests/tool-surface.test.ts
   npx tsx tests/tool-descriptions-scan.test.ts
   npm test
   npx tsx scripts/agent-ux-eval.mts
   npx tsx scripts/agent-ux-control.mts
   npx tsx scripts/context-cost-ci.mts --recorded
   ```

   `npm test` runs the 88 suites, including `tests/host-smoke.test.ts`.
5. Write `console/docs/proof/r<round>-<slug>.md`, stage it with
   `git add -f`, and add an entry under `## Unreleased` in
   `console/CHANGELOG.md`. Record the real commands, results and what stayed
   unchanged. Never edit a proof from an earlier round to match a new number.

## 2. Add or change a host

### Host list and generator

The host id is in two lists that must stay in sync:

- `SETUP_HOSTS` in `console/agent-env-mcp-server/src/setup-installer.ts`, with
  aliases in `HOST_ALIASES`, command detection in `COMMAND_FOR_HOST` and the
  install logic for the host's config file;
- `CONFIG_HOSTS` in `console/agent-env-mcp-server/src/config-snippets.ts`,
  with the printed snippet in `renderConfigSnippet`.

`config <host>` is the local generator. From a built standalone checkout run
`node dist/index.js config <host>`; from the console run
`node console/bin/entrypoint.mjs config <host>`. It prints a local `stdio`
snippet with `--profile gateway` by default. Add `--oauth` or `--remote` for
the remote URL, and `--token-env <VAR>` only for an environment reference.
Never print a token value.

### Host matrix

The matrix has two copies that must be byte-identical:
`agent-env-mcp-server/src/lib/host-matrix.ts` and
`console/agent-env-mcp-server/src/lib/host-matrix.ts`. Add or change the entry
in both. An entry needs `host`, `name`, `minVersion`, `verifiedVersion`, the
six support fields (`apps`, `clientCredentials`, `enterpriseAuth`, `skills`,
`tasks`, `events`), `defaultProtocolEra`, `protocolNote`, at least one source
in `sources`, `knownBugs` and `listedInClientMatrix`.

`checkedAt` is an optional per-row ISO date; the fallback is
`HOST_MATRIX_CHECKED`. A date in the future fails. An `unknown` cell or era
needs a concrete reason in `unknownReason` or `protocolNote` that says
`unknown` and names the missing source. A row older than **45 days** prints a
refresh warning; `HOST_MATRIX_FRESHNESS_STRICT=1` turns it into a failure.

### Doc page and test

1. Add `console/docs/hosts/<host>.md`. It must start with a `# ` heading, be
   longer than 100 characters, contain the section
   `## Host support (<checkedAt or HOST_MATRIX_CHECKED>)` and state the
   verified version.
2. Add the row to the table in `console/docs/host-matrix.md` with the same
   minimum version, verified version, six capability cells and default era
   prefix as the code. Add the host to the tables in
   `console/docs/hosts/README.md`. Follow the refresh checklist in that file.
3. Run the host smoke test from `console/`:

   ```sh
   npx tsx tests/host-smoke.test.ts
   ```

   This test is part of `npm test`. It compares both matrix copies, checks
   `HOST_MATRIX` keys against `SETUP_HOSTS`, checks every table row and host
   page, and checks freshness. It also pins the host count at **20** in both
   `Object.keys(HOST_MATRIX).length` and `SETUP_HOSTS.length`. A twenty-first
   host needs an explicit decision and an intentional update to that test.

## 3. Change a documented number

Numbers come from one source. Change the source, then the pages and generated
files that read it. Do not edit a generated file or the copied number alone.

| Number | Single source | Check |
| --- | --- | --- |
| Tools, groups, profiles | `console/agent-env-mcp-server/src/tools/env.ts` (`TOOL_GROUPS`, `MCP_CLIENT_PROFILES`) | `check:facts`, `verify:docs`, `npx tsx tests/tool-surface.test.ts` |
| Suites | the `ALL 88 ALL-IN-ONE …` line printed by `console/tests/self-improvement.test.ts` | `check:facts`, `verify:docs` |
| Console version | `console/package.json` | `check:facts`, `verify:docs`, `context-cost-ci.mts --recorded` |
| Site counts and measured values | `src/facts.ts` | `check:facts` |
| Profile tokens and prefix hashes | `console/docs/proof-agent-ux/tools-snapshot.json` and `console/scripts/context-cost-prefix-hashes.json` | `npx tsx scripts/context-cost-ci.mts --recorded`, `--live` |
| Measured schema tokens | `console/docs/proof-agent-ux/tasks.json` | `check:facts` |
| Host capability cells | `console/agent-env-mcp-server/src/lib/host-matrix.ts` (both copies) | `npx tsx tests/host-smoke.test.ts` |

Run `check:facts` from the repository root:

```sh
MCP_AIO_DIR=. bun run check:facts
```

`MCP_AIO_DIR=.` reads this checkout. `--write` regenerates
`src/chart-data.ts`, `src/profile-data.ts`, `src/catalog-data.ts`,
`src/cost-data.ts`, `src/calculator-evidence.generated.ts`,
`src/accuracy-data.ts`, `src/learning-data.ts` and
`console/agent-env-mcp-server/src/lib/schema-tokens.generated.ts`. The check
also validates `console/docs/proof-agent-ux/tools-snapshot.json`,
`console/docs/proof-agent-ux/tasks.json`,
`console/docs/proof-agent-ux/eval.json`, the control report, the frozen query
files and their sidecars, and the copied numbers in `console/README.md` and
`console/docs/tool-discovery.md`. Update `src/facts.ts` by hand when a count
moves, then run `--write`. `bun run check:repo` is the warning-only variant
used by the `Site version` workflow.

Run `verify:docs` from `agent-env-mcp-server/`:

```sh
npm run verify:docs
```

It checks every relative link and `#anchor`, every cited repository path,
tool count claims (399 tools, 53 groups), suite and profile counts, the console
README heading and catalogue rows, pending suite rows in
`console/docs/suite-catalog.md`, the meta description in `index.html`, the
counts in `docs/all-in-one-plan.md`, runbook SLO rows and unpublished version
claims.

The live cost check also compares the README profile table within **1 token**
and the `console/docs/tool-discovery.md` estimate within **10%**. The USD
figures in `console/docs/context-cost-model.md` are recomputed by
`console/scripts/context-cost-check.mts`; `npx tsx scripts/context-cost-ci.mts
--recorded` runs all of these checks offline.

## 4. Frozen probes and prefix hashes

### Frozen query and probe sets

Control query files (`console/scripts/agent-ux-control*-queries.json`), probe
files (`console/scripts/agent-ux-r68-probes.json`,
`agent-ux-r80-probes.json`, `agent-ux-r88-probes.json`,
`agent-ux-r91-probes.json`, `agent-ux-r106-probes.json`), the blind set
`console/scripts/agent-ux-r221-blind-queries.json` and the real-model task set
`console/scripts/real-model-eval-tasks.json` are frozen. Each has a `.sha256`
sidecar (or a `sha256` value in `console/scripts/agent-ux-eval-config.json`)
that the harness checks with `verifyControlFileChecksum` and refuses to run
when it differs.

Rules:

- Write a new set with a new method and freeze it with its SHA-256 **before**
  the first run. Commit the `.sha256` sidecar with the set.
- Never edit a query or task after its first measurement. Add a new set
  instead. A fix after seeing a result is reported as an after-fix rerun; it
  does not replace the published first-run baseline and the frozen file does
  not change.
- Tuning sets (`control1`–`control3`) gate CI. Measurement sets
  (`control4`–`control12`) and the probe sets are informational and never
  block CI. A passing tuning set with any margin below 0.03 is marked
  “na granicy” as a warning.
- Re-freezing is allowed only when you create a new set: new file, new
  sidecar, new entry. An existing frozen file and its sidecar are never
  rewritten. The full rule is in `console/docs/tool-search-quality.md` and
  `console/docs/agent-ux.md`.

Run the evaluators from `console/`:

```sh
npx tsx scripts/agent-ux-eval.mts
npx tsx scripts/agent-ux-control.mts
```

The CI job `Agent UX evaluation` runs the snapshot check, both evaluators and
prints the threshold rows from `console/docs/proof-agent-ux/eval.json`; it
keeps the reports as artifacts.

### Prefix hashes

`console/scripts/context-cost-prefix-hashes.json` stores the SHA-256 of
`JSON.stringify(tools)` in server order for all 7 profiles, with tool count,
byte count and token count. `npx tsx scripts/context-cost-ci.mts --recorded`
(CI job `Context cost claims`) is blocking. `npx tsx
scripts/context-cost-ci.mts --live` is non-blocking and also runs in-process
when no live URL is set.

The live check requires the exact prefix bytes across repeat calls and a
fresh restart, the README table within 1 token and the discovery estimate
within 10%. It fails when a profile hash changes while the version did not
change. Update hashes only after a real release: bump the console version
first, then from `console/` run:

```sh
npx tsx scripts/context-cost-check.mts --live --write-hashes
```

Never run that command to get a green run while the version stays 0.1.76.

## 5. What never to change to get a green run

Do not touch any of these to make a failed check pass. Fix the cause, or
record a separate decision with fresh evidence.

- **Startup and memory gate** (`console/scripts/startup-gate-config.json`):
  `coldStartMs` 950 ms (R557; was 675 ms), `rssAfterStartMb` 218 MB, `rssAfter100CallsMb`
  270 MB, `warnWithinPct` 10. The gate uses 31 fresh processes (median).
  `npx tsx scripts/bench-server.mts --startup-profile --runs=3` writes phase
  medians/min/max; `scripts/compare-startup-profile.mts` compares a profile with
  the previous CI artifact (warn 80/25/25/120 ms for modules/init/routes/total).
  See `console/docs/timing-gates.md`. A threshold moves only from fresh
  multi-run evidence and a recorded decision (D26-A).
- **Server speed and memory** (`console/scripts/bench-server-config.json`):
  `callP95Ms` 1000 ms, `maxP95RegressionPct` 5, baseline in
  `console/docs/proof-agent-ux/startup-baseline.json` (247.21 ms, so the
  5% limit allows 259.57 ms), `coldStartMs` 3000 ms, RSS 450/700 MB. Five
  trials of 300 calls, 20 warm-up calls, cold start median of 3 fresh
  processes.
- **Lighthouse** (`lighthouserc.json`): Performance 95, Accessibility 100,
  Best practices 100, SEO 100, median of 3 runs.
- **Conformance baseline** (`console/scripts/mcp-conformance-expected-failures.yaml`):
  pinned to `@modelcontextprotocol/conformance` 0.2.0. Update it only for an
  intentional change that adds or removes a known failure, with the proof for
  that round. Do not delete a known failure to hide a regression.
- **Frozen sets and sidecars** (section 4): never edit, truncate or rewrite a
  query set, task set or `.sha256` sidecar after its first run.
- **Prefix hashes** (`console/scripts/context-cost-prefix-hashes.json`): never
  update them without the release version bump.
- **Pinned manifest and scan report**: `npm run surface:pin` writes
  `console/surface-pin.json`; never edit it by hand. `npm run security:scan`
  writes `console/docs/proof-security/dependency-scan.md` and fails on a high
  finding. CI runs `git diff --exit-code -- docs/proof-security/dependency-scan.md`
  after the scan, so refresh the report by running the scan, not by editing
  it. See `console/docs/proof-security/README.md`.
- **Gate integrity**: every job runs `.github/actions/gate-integrity`. A rerun
  (attempt 2 or later) always fails. Fix the first failure in a new commit.
  Do not skip a test, weaken an assertion or lower a limit.
- **Past proofs and the version**: do not rewrite a proof from an earlier
  round, and do not bump the version to make a check pass without a release
  decision.

## 6. Local command order before a push

Start with a clean tree and `git pull --rebase origin main`. Run the checks
in the order the workflows run them.

### Generated artifacts first (`cd console`)

Before the long command lists, check that every committed generated artifact
matches its source:

```sh
npm run verify:generated
```

It runs the read-only freshness check for the security scan report, the
capability map, the site facts files, the `tools/list` snapshot, the
context-cost report and `src/build-id.ts`. It prints one line per artifact:
`fresh` or `stale`, with the command that fixes a stale one. It exits 1 on
any stale artifact and never rewrites a tracked file. The same command runs
in CI in the `Dependency and surface scan` job.

### Console (`cd console`)

```sh
npm ci
npm run lint
npm run i18n:gate
npm run build
npm test
npx tsx scripts/agent-ux-snapshot.mts
npx tsx scripts/agent-ux-eval.mts
npx tsx scripts/agent-ux-control.mts
npx tsx scripts/context-cost-ci.mts --recorded
npm run surface:pin
npm run security:scan
git diff --exit-code -- docs/proof-security/dependency-scan.md
```

Also run these when the change touches the server or the benchmark:

```sh
npm run build:server
npx tsx scripts/bench-server.mts --startup-gate --no-write
npm run bench:server
```

`npm run security:scan` must run after `npm run surface:pin` so the report
written by the scan matches the current surface. `npm run capability-map --
--write` refreshes `console/docs/capability-map.md` when capabilities change.
The `Console widths` job runs `npx tsx scripts/i18n-widths.mts`; the
`Operator console` job runs the lint, `npm run i18n:gate`, build and `npm test`
commands above.

### Standalone server (`cd agent-env-mcp-server`)

```sh
npm ci
npm run typecheck
npm run build
npm test
npm run verify:hosting -- --docs-only
```

`npm test` runs the build, `npm run test:gate`, `npm run verify:registry`,
`npm run verify:docs` and `npm run smoke`. `npm run verify:hosting` needs a
real Docker daemon and runs in the `Real Docker` CI job; exit 2 means no
daemon, and CI treats that as a failure.

### Site (`repository root`)

The root site installs from `bun.lock`, so `npm audit` does not work there;
`bun run security:audit` wraps `bun audit --json` and fails on any advisory.
The `Root site` CI job runs it after `bun install --frozen-lockfile`.

```sh
bun install --frozen-lockfile
bun run security:audit
bun run typecheck
bun run build
MCP_AIO_DIR=. bun run check:facts
```

### Final gates and push

```sh
cd agent-env-mcp-server && npm run verify:docs
cd .. && MCP_AIO_DIR=. bun run check:facts
```

Commit, pull with `git pull --rebase origin main`, and push to `main`. CI runs
the jobs in `.github/workflows/ci.yml`,
`.github/workflows/startup-memory-gate.yml` and
`.github/workflows/lighthouse.yml`.

A small check asserts that every `npm run`, `bun run` and `tsx` command named
in this guide exists in a `package.json` or a workflow:

```sh
npm run check:contributing-guide
```
