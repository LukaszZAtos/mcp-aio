# R231 / R33 — honest new-user quality signal: real-model task-success harness and per-stage frozen sets (T27, T28)

## Summary

This round adds the evaluation-realism items from
`console/docs/roadmap-2026-12-next.md` / `console/docs/research/round24-2026-12.md`
(G7): T27, a task-success harness for a real model on a frozen task set, and
T28, the per-stage frozen-set rule in the documentation. No ranking change, no
tool-ID/name rule, no threshold change, no new MCP tool, no version change
(0.1.72, 386 tools in 52 groups, 88 suites, 7 profiles), no publish, tag or
force push. Existing R2/R221 sets were not edited.

## T27 — real-model task-success harness

- **Frozen task set:** `console/scripts/real-model-eval-tasks.json` has 17
  tasks (`stage`: R231 / G7 T27, round 33). Coverage: search (3), select (3),
  arguments (4), reading the result back (3) and 2–4-step chains (4). Each task
  has a goal shown to the model and a hidden expected plan: logical tool calls
  in order, required argument values, optional result text and required final
  answer text.
- **Hash before first run:** `console/scripts/real-model-eval-tasks.json.sha256`
  is committed with the set and holds
  `77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600`
  (SHA-256 of the JSON bytes). The harness verifies the sidecar before any
  model call and refuses to run when the bytes differ. The set is frozen before
  its first real-model run and was not tuned on.
- **Harness:** `console/scripts/real-model-eval.mts` (core in
  `console/scripts/lib/real-model-eval.mts`). It starts the real MCP server in
  a temporary home/workspace, lists tools for the chosen profile (`--mode
  gateway` default, or `--mode direct`), runs an OpenAI-compatible chat loop
  with tool calling, executes every tool call through the real `/mcp`
  endpoint, and records the call shape (direct, gateway with `tool_dispatch`
  unwrapped to the logical tool, or code mode if the model calls
  `code_mode_exec`). It measures: correct tool choice, required arguments,
  non-empty matching result, final answer reading the result back, token usage,
  duration, errors, per-task pass/fail reason, explicit failure list and
  averages (pass rate, tokens/task, ms/task, read-result rate).
- **Model and settings:** the task set pins the provider defaults
  (`openai-compatible`, model `gpt-4o-mini`, temperature `0`, maxTokens `1600`,
  maxTurns `8`) and the env names. The result records the effective model id,
  temperature, max tokens, measurement date, task-set hash, server version
  (`0.1.72`) and call shape. The API key, base URL and model override come ONLY
  from the environment: `EVAL_MODEL_API_KEY` (or `OPENAI_API_KEY`),
  `EVAL_MODEL_BASE_URL`, `EVAL_MODEL`. No secret or endpoint is stored in the
  repo or the result.
- **First real-model result: pending key.** The environment has no
  `EVAL_MODEL_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` or model endpoint
  set. No real-model result was invented: the harness exits with code 2 and
  prints `pending key`. One command to run when a key is available (from
  `console/`):

  ```
  EVAL_MODEL_API_KEY=... npx tsx scripts/real-model-eval.mts --mode gateway
  ```

  Optional overrides: `EVAL_MODEL_BASE_URL=...`, `EVAL_MODEL=...`,
  `--mode direct`, `--output <json>`, `--md <md>`. Default report paths are
  the `r231-real-model-eval.json` and `r231-real-model-eval.md` files in the
  `console/docs/proof-agent-ux` directory (written only after a successful
  run; they do not exist while the first result is pending key).
- **Deterministic fake fixture:** `npx tsx scripts/real-model-eval.mts --fake
  --output /tmp/r231-fake.json --md /tmp/r231-fake.md` ran the same harness
  against the real server with the deterministic fake agent derived from the
  expected plan. Result: **17/17 tasks passed** (a fixture result, clearly
  labelled `FAKE fixture (not a real model measurement)` in the output and in
  the fixture report, not a model measurement). It proves server execution,
  argument matching, result reading and scoring end to end. Without a key the
  real run stays pending and no result file is written.
- **Tests:** in the existing `console/tests/tool-search-quality.test.ts` suite
  (no new suite, 88 stays): task-set checksum equals the sidecar; a changed
  task set is rejected; env-only model settings are resolved; the fake agent
  passes 17/17; a wrong tool, wrong arguments and an empty final answer each
  fail with a reason; result validation catches missing/foreign task-set hashes,
  bad pass counts and a non-list failures field; a fully failing fake run lists
  all failures beside the zero average; the T28 documentation text is present.

## T28 — per-stage frozen-set rule

`console/docs/tool-search-quality.md` now has the section **Per-stage
frozen-set rule (R221 / R231 T28)** (English):

1. every stage opens a new blind set with a new method;
2. the `.sha256` sidecar is committed before the first run and the harness
   refuses a changed set;
3. existing R2/R221 sets (`control1`–`control12`,
   `agent-ux-r221-blind-queries.json` and other `agent-ux-*` sets) are
   read-only and never tuned on;
4. the first result is published without changes (blind baseline), reruns
   after fixes are regression values;
5. failures are reported beside averages, tokens and time;
6. a missing key/endpoint says `pending key`; a fake fixture is labelled as a
   fixture.

`console/docs/research/round24-2026-12.md` section 8 now points to this rule
and to the T27 task set/harness. First real-model result for the R231 set:
**pending key** (no key in the environment; command above).

## Commits

- T27/T28 commit: `feat(eval): add real-model task-success harness and frozen-set rule (R231/T27, T28)` (the final `main` commit hash is in the round report; the commit includes the regenerated dependency-scan report and the small R228 proof path fix needed for `verify:docs`).

(Temporary push workflow and its helpers are not part of the final tree.
`_unused-keys.mjs` and `console/p3/` stay untracked.)

## Gates

| Gate | Result |
| --- | --- |
| `console/`: `npm run lint` | PASS |
| `console/`: `npm run build` | PASS (client + server bundle) |
| `console/`: `npm run i18n:gate` | PASS (108 UI files + server files) |
| `console/`: full `npm test` | PASS, exit 0 on the merged tree (all suites, 69 `PASS` lines) |
| `agent-env-mcp-server/`: `npm test` | PASS, 557 passed / 0 failed |
| `console/`: `npm run security:scan` | PASS, `high=0 medium=80 files=307`, `surfacePin=match surfaceManifest=match` |
| root: `npm run check:facts` | PASS (0.1.72, 386 tools in 52 groups, 88 test suites, 7 test profiles) |
| `agent-env-mcp-server/`: `npm run verify:docs` | PASS |

Focused checks: `npx tsx tests/tool-search-quality.test.ts` PASS (including R231
T27/T28); fake harness CLI 17/17 PASS (fixture); missing-key CLI exits 2 with
`pending key` and writes no result. Full console `npm test` ran as one
invocation on the merged tree and ended with exit 0; the final `PASS` lines
included R231 T27/T28 and R228 T14 with no assertion failures.

Other rounds landed on `origin/main` during this work (R227/R28 hosts, tool
search evaluation fixes, docs updates). This round was rebased on top of them;
the only conflict was `console/docs/proof-security/dependency-scan.md`, resolved
by regenerating the report with `npm run security:scan` on the merged tree.
The proof also fixed one non-existent backticked path in the R228 proof
(the generated SBOM path -> prose) so `verify:docs` passes on the merged tree.
`console/CHANGELOG.md` kept both the upstream entries and this round's entry.
