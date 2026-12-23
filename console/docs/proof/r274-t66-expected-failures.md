# R274 — expected-failures baseline for the conformance audit (T66)

Date: 2026-12-19
Base commit: `c841a1b9` (`main` after R271/T62, R275 and R272/T67; tracked tree clean except R274 changes and untracked `console/p3/`)
Suite: `@modelcontextprotocol/conformance@0.2.0`, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`
Requirements sets: `2026-07-28` and `2025-11-25`
Facts: console 0.1.72, 397 tools / 53 groups / 88 suites / 7 profiles / 20 hosts; npm `agent-env-mcp-server` 0.2.0 = 88 tools / 22 groups

## Baseline file

Path: `console/scripts/mcp-conformance-expected-failures.yaml`

The baseline is pinned to suite 0.2.0 and lists **27 failing checks** in the 9
optional, not-scored `io.modelcontextprotocol/tasks` (SEP-2663) scenarios. It
uses the suite's `<scenario>:<check-id>` YAML list under `server:` and contains
only per-check entries, never whole-scenario names:

- `tasks-capability-negotiation` — 2 checks
  (`sep-2663-server-rejects-undeclared-client`,
  `tasks-per-request-meta-opt-in`)
- `tasks-dispatch-and-envelope` — 5 checks
  (`tasks-server-directed-creation-no-hint`,
  `sep-2663-legacy-task-param-ignored`, `tasks-immediate-result-shortcut`,
  `tasks-result-type-complete-on-non-task-responses`,
  `sep-2663-durable-create-strong-consistency`)
- `tasks-lifecycle` — 8 checks (`tasks-sync-tool-call`,
  `sep-2663-result-type-task-on-create`,
  `sep-2663-tasks-get-status-working`, `sep-2663-tasks-get-status-completed`,
  `sep-2663-tool-error-uses-completed-status`,
  `sep-2663-tasks-get-status-failed`, `sep-2663-cancel-ack-empty-result`,
  `tasks-cancel-terminal-idempotent-ack`)
- `tasks-mrtr-composition` — 1 check
  (`sep-2663-mrtr-synchronous-before-task-creation`)
- `tasks-mrtr-input` — 3 checks (`sep-2663-tasks-get-status-input-required`,
  `tasks-mrtr-tasks-update-resumes`, `tasks-mrtr-partial-fulfillment`)
- `tasks-request-headers` — 3 checks
  (`tasks-headers-tolerate-mcp-method-on-tools-call`,
  `sep-2663-routing-headers-accepted-on-tasks-get`,
  `sep-2663-server-rejects-mismatched-mcp-name-on-tasks-get`)
- `tasks-request-state-removal` — 1 check
  (`tasks-request-state-removal-setup`)
- `tasks-required-task-error` — 1 check
  (`sep-2663-server-returns-missing-capability-when-required`)
- `tasks-wire-fields` — 3 checks (`tasks-wire-field-renames`,
  `tasks-no-early-ttl-expiry`, `tasks-no-related-task-meta-on-inlined-result`)

The file also records the suite gitHead, audit date and the rule that entries
are per-check and updated only with an intentional proof/change. No fixture
tool was added to the product catalogue and the R264 fixture adapter semantics
were not changed.

## Helper changes

`console/scripts/mcp-conformance-audit.mts`:

- accepts optional `--expected-failures <path>` (resolved relative to the
  current directory; missing path or missing/malformed/duplicate baseline
  entries fail before the long suite run);
- parses the pinned YAML subset (`server:` list of `<scenario>:<check-id>`,
  comments and blank lines allowed; only per-check server entries accepted);
- after both server requirements runs, reads every saved
  `server-<revision>/server-<scenario>-<timestamp>/checks.json` (so
  `not_scored` tasks scenarios are included, unlike the suite's own
  requirements baseline which filters to scored scenarios and tolerates absent
  per-check entries);
- treats a check with status `FAILURE` as a failure; `WARNING` (SHOULD) checks
  do not enter the baseline and do not trigger a regression;
- reports:
  - `[audit] expected-failures baseline: <path>`
  - `[audit] baseline entries=N matched=N unexpected=N stale=N`
  - `NEW <scenario>:<check-id>` under
    `[audit] unexpected failures (regressions, not in baseline):`
  - `STALE <scenario>:<check-id>` under
    `[audit] stale baseline entries (now passing, skipped, or absent):`
  - `[audit] baseline OK: all failures are expected and no stale entries` when
    both unexpected and stale lists are empty;
- exits 1 when any unexpected failure or stale entry exists (or the baseline
  file is invalid), otherwise 0. Without the flag the helper keeps its old
  behavior (server non-zero is informational; auth metadata failure still exits
  1).

## Audit runs and synthetic detection

Raw logs and artifacts are temporary under `/tmp/r274-audit-*.log` and
`/tmp/mcp-conformance-audit-r274-*` (not committed).

### With the real baseline

From `console/`:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r274-with \
  --expected-failures scripts/mcp-conformance-expected-failures.yaml
```

Exit 0. Suite totals unchanged: `2026-07-28` 165 passed / 27 failed,
`2025-11-25` 82 passed / 0 failed, authorization metadata 2/2 on both
revisions. Baseline report:

```text
[audit] baseline entries=27 matched=27 unexpected=0 stale=0
[audit] baseline OK: all failures are expected and no stale entries
```

### Without the baseline

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r274-without
```

Exit 0. Same totals: 165/27, 82/0, auth metadata 2/2 on both revisions; no
baseline report is printed and no baseline file is required.

### Synthetic new failure (regression) detected

Temporary baseline `/tmp/r274-baseline-new.yaml` is a copy of the pinned file
with one entry removed: `tasks-lifecycle:tasks-sync-tool-call`. Run:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r274-new \
  --expected-failures /tmp/r274-baseline-new.yaml
```

Exit 1. Output:

```text
[audit] baseline entries=26 matched=26 unexpected=1 stale=0
[audit] unexpected failures (regressions, not in baseline):
  NEW tasks-lifecycle:tasks-sync-tool-call
```

### Synthetic stale entry detected (now passing and absent)

Temporary baseline `/tmp/r274-baseline-stale.yaml` is the pinned file plus two
extra entries: `tools-list:tools-list` (a check that passes in both revisions)
and `tasks-lifecycle:removed-check-id` (a check id that is absent from the
run). Run:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r274-stale \
  --expected-failures /tmp/r274-baseline-stale.yaml
```

Exit 1. Output:

```text
[audit] baseline entries=29 matched=27 unexpected=0 stale=2
[audit] stale baseline entries (now passing, skipped, or absent):
  STALE tools-list:tools-list
  STALE tasks-lifecycle:removed-check-id
```

This proves both stale cases named in the task: a listed failure that now
passes and a listed failure that disappeared.

## Documentation

- `console/docs/mcp-conformance.md`: added `Expected-failures baseline (R274 /
  T66)` with the file path, command, per-check format, `NEW` (regression) and
  `STALE` (passing/skipped/absent) reporting, exit codes, `WARNING` handling and
  the unchanged no-CI-gate note (D15 open); updated dated base commit.
- `console/CHANGELOG.md`: entry under `## 0.1.72` (no version bump).

No changes to `console/docs/mcp-conformance-extensions.md` or its R271/T62
proof, fixture adapter semantics, product tools, thresholds, gates, profiles,
rankings, workflows, package versions or facts. Files changed: audit helper,
new baseline YAML, `mcp-conformance.md`, `CHANGELOG.md`, regenerated
`dependency-scan.md` and this proof (`git add -f`).

## Local gates

- Audit helper with baseline: exit 0, baseline 27 matched / 0 unexpected /
  0 stale; `2026-07-28` 165/27, `2025-11-25` 82/0, auth metadata 2/2 each.
- Audit helper without baseline: exit 0, same audit totals.
- Synthetic new failure run: exit 1, `NEW tasks-lifecycle:tasks-sync-tool-call`.
- Synthetic stale run: exit 1, `STALE tools-list:tools-list` and
  `STALE tasks-lifecycle:removed-check-id`.
- `npm run lint` (`tsc --noEmit`): exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` (from repo root, the package
  with the docs script): exit 0.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` from repo root: exit 0
  (`facts match: 0.1.72`, 397 tools in 53 groups, 88 test suites, 7 profiles;
  npm package remains 0.2.0 = 88/22).
- `cd console && npm run security:scan`: exit 0; report content changed only in
  source line counts and audit-helper line references (`files=318`, `high=0`,
  `medium=84`), so `console/docs/proof-security/dependency-scan.md` was
  regenerated and committed.

## CI after push

Pushed to `main`: `35edc0fe` (audit helper, pinned baseline YAML,
documentation, regenerated security scan report and this proof). Check runs
read about 3 minutes after push for `35edc0fe`
(`/repos/LukaszZAtos/mcp-aio/commits/35edc0fe/check-runs`): **23 runs,
20 success, 3 in progress, 0 failures** at that read. The 3 in-progress jobs
were `Operator console`, `Console widths` and `Scores against the budget`; all
completed jobs were green, including `Documentation claims`, `Dependency and
surface scan`, `Node 20`, `Node 22`, `Node 24`, `Official client
interoperability`, `Real Chromium`, `Real Docker`, `Composite action`, `MCP
Registry entry`, `Console container image`, `Agent UX evaluation`, `Root site`,
`Server memory load`, `Server speed and memory`, `Packed tarball`, `npm
tarball`, `Page against the repository` and `Server startup and memory gate`.

## Rebase note

While R274 was in progress `main` advanced with R271/T62, R275 cross-links and
R272/T67. R274 was rebased onto `c841a1b9`; the `console/CHANGELOG.md` conflict
was resolved by keeping both the R275 and R274 entries (upstream first), and
the R275 cross-link section in `console/docs/mcp-conformance.md` was kept. The
security scan, `lint`, `verify:docs`, `check-facts` and the baseline audit
gates were rerun after the rebase. `console/docs/mcp-conformance-extensions.md`
and its R271/T62 proof were not edited by R274.
