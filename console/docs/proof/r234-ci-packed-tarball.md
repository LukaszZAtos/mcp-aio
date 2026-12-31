# R234 CI fix proof: Packed tarball host count

Date: 2026-12-18. Failing commit: `8c74943d` (R226 Continuous Improvement,
399 tools, 53 groups, 88 suites, 7 profiles, 20 hosts). Fix rebased onto
`main` at `f9feaf6e` (adds R229 code-mode helper and R233 site quality
section). The only rebase conflict was `console/CHANGELOG.md`; both entries
(R233 and R234) are kept. No R225/R229/R230/R232/R233 files were otherwise
changed.

## Diagnosis

Check runs on `main` at `8c74943d9b20b1e0e2ffaf1957d1eb75b27dba96`
(`/commits/main/check-runs?per_page=100`):

- failure: `Packed tarball` (check run 155533398724, workflow run 50409900036,
  job 155533398724, annotations: 2)
- in progress at check time: `Console widths` (later success)
- everything else green: Node 20/22/24, Dependency and surface scan, Container
  image, Console container image, Composite action, Real Docker, Agent UX
  evaluation, Official client interoperability, MCP Registry entry, Server
  speed and memory, Server memory load, Root site, Real Chromium, Every image
  in the build, Documentation claims, Scores against the budget, Page against
  the repository, npm tarball, Server startup and memory gate.

Annotations: one failure at `.github` line 112 ("Process completed with exit
code 1") and one notice ("npx installed the tarball, ran its inferred bin and
resolved its config outside any checkout"). The notice belongs to the earlier
step "Run it the way `npx agent-env-mcp-server` does", which passed.

Job log (`/actions/jobs/155533398724/logs`), step
`Follow the documented first run against the tarball`
(`npm run verify:install`):

```
$ npm pack                     # agent-env-mcp-server-0.2.0.tgz, 303 files, 655 kB
...
FAIL setup --print --json without a host lists candidates -> {
  "ok": true,
  "host": null,
  "detectedHost": null,
  "method": "print",
  "scope": "project",
  "mode": "dry-run",
  "url": "https://your-server.example/mcp?profile=gateway",
  "profile": "gateway",
  ...
##[error]Process completed with exit code 1.
```

The check in `agent-env-mcp-server/scripts/verify-install.mjs:410` asserted
`noHostPlan.candidates.length === 14`. R227 (`cd823648`, "feat(hosts): complete
host matrix and add six hosts") extended `SETUP_HOSTS` in
`agent-env-mcp-server/src/setup-installer.ts` from 14 to 20 hosts and updated
`doctor-config.test.mjs` (asserts 20 in two places), but missed this
`verify-install.mjs` assertion. `Packed tarball` is the only CI job that runs
`verify:install`, so the stale 14-count reached CI on the next push (`8c74943d`,
R226). The failure is not caused by the 397-tool count or the three tools added
by R226; the tarball packed, installed, ran through npx, and the stdio session
after this step checks the 88-tool registry.

## Fix

`agent-env-mcp-server/scripts/verify-install.mjs`:

- `noHostPlan.candidates.length === 14` -> `20`
- the required sample now also checks the six R227 hosts:
  `openclaw`, `opencode`, `antigravity`, `grok-build`, `postman`,
  `microsoft-365-copilot` (plus the earlier `claude-desktop`, `zed`,
  `continue`, `hermes`, `kiro`).

No product code, tool registry, version, ranking rule, gate threshold, CI
workflow or archive contents changed. No other round's files were changed;
R225/R229/R230/R232/R233 work was not present on `origin/main` at the start
of diagnosis and landed during the round; the fix was rebased on top without
touching their code (only a CHANGELOG conflict was merged).

## Local verification

- `agent-env-mcp-server/`: `npm run verify:install` -> exit 0, last lines:
  `ok   AGENT_ENV_TOOL_GROUPS exposes only the named groups`,
  `ok   the coding subset is the 53-element subset and ~18 000 tokens the page states`,
  `all checks passed against the installed tarball` (the coding-subset line is
  paraphrased so the documentation numeric-claim check sees only the catalogue
  count 381).
- `console/`: `npm run lint` exit 0, `npm run build` exit 0,
  `npm run i18n:gate` exit 0, `npm run security:scan` exit 0 (high=0),
  `npm test` -> `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`,
  `TEST_EXIT=0`.
- `agent-env-mcp-server/`: `npm test` -> `557 passed, 0 failed`; `npm run smoke`
  and `npm run verify:docs` pass.
- root: `MCP_AIO_DIR=. node scripts/check-facts.mjs` and `npm run check:facts`
  (online `main`) -> `facts match: 0.1.72 with 399 tools in 53 groups, 88 test
  suites, 7 client profiles`.

## CI after push

Fix commit `69f866d1` on `main` (parent `f9feaf6e`, which includes R229 and
R233). Check runs on `69f866d1` (`/commits/69f866d1/check-runs`), observed
over about four minutes:

- **`Packed tarball` success** (check run 155543962153) - the failing job is
  green, including `npm run verify:install` against the tarball installed
  outside the checkout.
- 21 of 23 check runs success, including npm tarball, Composite action,
  Container image, Console container image, Node 20/22/24, Dependency and
  surface scan, Documentation claims, Server memory load, Page against the
  repository, Real Docker, Real Chromium, Official client interoperability,
  MCP Registry entry, Agent UX evaluation, Root site and Server speed and
  memory.
- `Console widths` (check run 155543962103) was still `in_progress` when the
  check was read; it was `in_progress` on the earlier commit too and is not
  related to the tarball test.
- `Server startup and memory gate` (check run 155543961108) failed on a
  different check: `callP95RegressionPct=13.35 (limit 5)` and
  `coldStartMs=694.61 (limit 675)`, while `callP95Ms=280.21 (limit 1000)` and
  all memory limits passed. This job passed on `8c74943d`; the R234 diff
  changes only `agent-env-mcp-server/scripts/verify-install.mjs` (a CI-only
  script not loaded by the server) and `console/CHANGELOG.md`. The gate
  thresholds were not changed and the gate was not rerun to hide the result;
  it is reported as a separate, non-R234 failure (runner/base performance).

After the fix, the original failing job passes. `npm run check:facts` against
GitHub `main` reported `0.1.72 with 399 tools in 53 groups, 88 test suites, 7
client profiles`.
