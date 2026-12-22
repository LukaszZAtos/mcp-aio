# R466 / T191 opt-in QA mode documentation — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, base `49dfff8c` (R464),
console version `0.1.75`. This is a **documentation-only** task: it adds no MCP
tool, no code path, no dependency, no `tools/list` byte and no prefix hash.
Default surface stays **391 tools in 52 groups** (394 group entries), 7
profiles, 20 hosts, 88 suites, version 0.1.75.

## 1. Deliverables

- `console/docs/qa-mode.md`: the dated operator note for the existing switch
  (`AGENT_ENV_EXTENDED_VERIFY=1` or `AGENT_ENV_EXTENDED_WORKFLOWS=1`), a local
  stdio host JSON example with the flag in `env`, the exact registered tool
  list, per-tool side effects and limits, and the operator guidance.
- Links from `console/docs/README.md` (document index),
  `console/docs/hosts/README.md` (host guidance),
  `console/docs/operator-runbook.md` (section 62, Polish operator guide) and
  `console/docs/proof/consolidation-optional-nightly.md` (optional flag list).
- `console/CHANGELOG.md` one `Unreleased` entry; round 41 plan marks T191 /
  R466 landed and updates the landed count to 3.

## 2. What the switch actually registers

Checked by reading `console/agent-env-mcp-server/src/runtime.ts` (the switch
around `registerVerificationAndWorkflowCatalogTools`) and the
`server.registerTool` calls in
`console/agent-env-mcp-server/src/tools/verification.ts` on this commit:

- 11 `verify_*` tools: `verify_typecheck`, `verify_test_suite`,
  `verify_build`, `verify_http_contract`, `verify_ui_browser_e2e`,
  `verify_accessibility`, `verify_security_static`, `verify_diff_review`,
  `verify_work_gate`, `verify_mcp_tools_health`,
  `verify_repo_secrets_hygiene`.
- 4 other tools in the same block: `workflow_match_task`,
  `workflow_catalog_install`, `workflow_auto_execute`,
  `tool_recommend_plan`.

Total: 15 additional tools added when the switch is on; none registered when it is off.
The round 41 research row said "10 `verify_*`" (an older count); this note
lists the actual 11 and keeps the honest limitation wording.

## 3. Limits stated in the note

- `verify_typecheck`, `verify_test_suite` and `verify_build` run local commands
  in the workspace; `verify_build` writes build output; `verify_test_suite`
  uses an allowlisted runner; timeouts are bounded by the tool schema.
- `verify_http_contract` makes an SSRF-guarded HTTP request to the caller URL;
  `verify_ui_browser_e2e` and `verify_accessibility` launch headless Chromium.
- `verify_accessibility` checks document `lang`, title, heading structure,
  `<main>`, unlabeled inputs and empty interactive controls. It is a DOM rule
  check, **not full axe-core/WCAG rules**.
- `verify_security_static` and `verify_repo_secrets_hygiene` use the shared
  local secret rule list introduced for `secret_scan` (R464); patterns are
  static hints and bounded by file caps.
- `verify_work_gate` is composite and inherits the side effects of the
  sub-checks selected by its flags.
- The default profile is not changed by the switch; the flag belongs to the
  server process, not to a client URL.

## 4. Verification performed

- `grep` of all `server.registerTool(` registrations in `verification.ts`
  returned the 15 names above; the switch condition in `runtime.ts` is the
  only registration gate for this block.
- `cd console && npx tsx scripts/verify-generated.mts` → `PASS
  verify:generated: 18/18 artifacts fresh` (generated data unaffected by docs).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → facts match 0.1.75 with 391
  tools in 52 groups, 20 hosts, 88 suites, 7 client profiles.
- `git diff --stat` for this commit touches only Markdown files.

## 5. Unchanged and left alone

- No tool, schema, description, annotation, snapshot, prefix hash, profile,
  host or version change; no new dependency.
- The hidden QA tools stay opt-in and off by default; no new accessibility or
  HTTP-contract tool was added.
- T190, T192, T193, T194, T195 and owner decisions T196-T202 remain planned.
