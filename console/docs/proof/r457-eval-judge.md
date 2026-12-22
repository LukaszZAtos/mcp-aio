# R457 / T182: advisory model-graded rubric evaluation (`eval_judge`)

Date: 2026-12-22. Branch `main`. Work started from `495fab89`; while this task
was in progress R456 (T181, `mcp_bridge_audit`) landed on `origin/main` at
`0784c7f9`. The work was rebased onto `origin/main` before commit and every
generated file was regenerated for the combined surface. Final tree: **392
tools in 52 groups** (R457 adds one tool, `eval_judge`, in the existing
`evaluation` group; R456 added `mcp_bridge_audit`). `ops` now has 229 entries
and `full` has 391; gateway 5, minimal 21, coding 40, orchestrator 58 and
research 180 stay. 88 test suites, 7 profiles, 20 hosts and version `0.1.75`
stay (no bump, publish, tag or deploy). No memory feature, site feature,
threshold or budget changed; only mirrored tool-count facts, generated files,
regenerated site data and index/README counts were synced so existing gates
stay green.

## 1. What changed

- `console/agent-env-mcp-server/src/ai/complete.ts` (new): shared
  `completeWithConfiguredProvider` used by both `ai_complete` and `eval_judge`.
  It resolves the key only through the existing `InferenceProviderStore`
  (`resolveActiveProvider`); the new code reads no key from a tool argument, a
  file or the environment itself.
- `console/agent-env-mcp-server/src/eval/judge.ts` (new): strict judge system
  prompt, deterministic user prompt (`RUBRIC` and `DRAFT` as data), SHA-256
  `promptHash` over `system + "\n\n" + user`, `ceil(chars / 4)` prompt
  estimate, output cap, JSON parser for `{score, reasons, evidence}` with
  score 0-100 and bounded lists, deterministic evidence matcher (sources
  `test`, `eval`, `audit`, `verify`, `verification`, `ci`, `gate`, `check`,
  matched by `taskId`, `runId` or output/draft hash; `eval_judge` is never
  treated as deterministic).
- `console/agent-env-mcp-server/src/tools/evaluation.ts`: registers `eval_judge`
  with seven flat parameters (`rubric`, `draft`, `tokenBudget`, `providerId`,
  `model`, `taskId`, `runId`), limits rubric 1-8,000 chars and draft
  1-16,000 chars before any provider call, rejects `estimatedPromptTokens +
  128 > tokenBudget` (`tokenBudget` 256-8,192, default 2,048), calls the
  configured provider through `completeWithConfiguredProvider` with JSON mode
  and the bounded output cap, and stores an outcome with
  `source: "eval_judge"`, `kind: "eval_judge"`, `outcome: "unknown"` plus the
  receipt fields. Annotations: `readOnlyHint: false`, `destructiveHint: false`,
  `idempotentHint: false`, `openWorldHint: true`. Without a usable provider it
  returns `EVAL_JUDGE_NO_PROVIDER` naming `ai_provider_list`, Settings >
  Secrets/`secret_set` or the provider environment variable, with no score and
  no outcome.
- `console/agent-env-mcp-server/src/tools/inference.ts`, `src/ai/router.ts`:
  `ai_complete` now uses the shared helper; the router accepts an optional
  output-token cap (`max_tokens` for OpenAI-compatible and Anthropic,
  `maxOutputTokens` for Gemini).
- `console/agent-env-mcp-server/src/runtime.ts`, `src/tools/env.ts`,
  `src/lib/tool-surface.ts`, `src/lib/capabilities.ts`: runtime wiring,
  evaluation group entry, core description short override and logical sibling
  (`eval_run`, `eval_compare`), capability keywords/limitation.
- `console/tests/large-results.test.ts` section 10d adds the offline R457
  coverage (88 suites stay 88); `console/docs/eval-judge.md` documents the tool,
  parameters, bounds, receipt, errors and advisory rule; one Unreleased
  `console/CHANGELOG.md` entry; `console/docs/continuous-improvement-tasks.json`
  marks T182 `landed` (round 40 `landed` 7, including T181 from R456).
- Mirrored counts and expectations updated for the combined 392-tool surface:
  existing tests, `scripts/clean-machine.mjs`, `console/scripts/docker-parity.sh`,
  `agent-env-mcp-server/scripts/clean-install-smoke.mjs`,
  `scripts/troubleshooting-data.mjs`, `scripts/capture-hero.mjs`, root and
  console READMEs, skills, docs and generated site data.

## 2. Real run: receipt, off path, over-budget path and cost

Method: a real in-process console app (`createMcpAioApp` with
`disableScheduler: true, allowLocalInference: true`) listened on
`127.0.0.1`, with a temporary home; tokens were claimed through the operator
API and calls used the modern `2026-07-28` `/mcp` `tools/call` path. The
sandbox has no paid provider API key, so the configured judge provider was a
local OpenAI-compatible HTTP mock on loopback (`r457-proof-judge`) saved
through `POST /api/inference/providers` with a dummy test key (never echoed in
the response or ledger). The mock returned fixed JSON verdict content and
reported `prompt_tokens: 321`, `completion_tokens: 57`, `total_tokens: 378`.
The server version was `0.1.75`; the combined registry had 392 tools.

### 2.1 No provider configured: off, clear action, no score, no ledger entry

```json
{
  "httpStatus": 200,
  "isError": true,
  "code": "EVAL_JUDGE_NO_PROVIDER",
  "message": "eval_judge is off because no inference provider is configured with a usable API key. No score was produced. Configure a provider first: open ai_provider_list, save its key in Settings > Secrets (or with secret_set) or set the provider environment variable (GEMINI_API_KEY for the built-in Gemini provider, for example OPENAI_API_KEY for OpenAI), then retry eval_judge.",
  "hint": "Use ai_provider_list to see providers and credentialSource; add or edit a provider in the operator console or REST API, then save the API key in Settings > Secrets or the server environment. eval_judge does not accept an API key argument.",
  "hasScore": false,
  "ledgerEvalJudgeBefore": 0
}
```

### 2.2 Over-budget and length limits: rejected before any provider request

The over-budget call used a short rubric and a repeated draft with
`tokenBudget: 256`; the provider request count stayed `0`.

```json
{
  "code": "EVAL_JUDGE_BUDGET_EXCEEDED",
  "message": "The judge prompt needs about 663 tokens plus at least 128 output tokens, but tokenBudget is 256. Shorten the rubric or draft, or raise tokenBudget up to 8192.",
  "hint": "Reduce the rubric or draft, or raise tokenBudget (256-8192). No provider tokens were spent.",
  "hasScore": false,
  "providerRequestsAfterRejects": 0,
  "rubricLimit": "EVAL_JUDGE_RUBRIC_TOO_LONG: The rubric is 8001 characters; the limit is 8000 characters. Shorten the rubric and retry.",
  "draftLimit": "EVAL_JUDGE_DRAFT_TOO_LONG: The draft is 16001 characters; the limit is 16000 characters. Shorten the draft and retry."
}
```

### 2.3 Successful judge call and receipt

Rubric:
`The output must name R457_PROOF_ROLLBACK and the rollback step. [2 points]`.
Draft:
`The draft names R457_PROOF_ROLLBACK and the rollback step. It also states the checks passed.`
A deterministic `outcome_record` fixture (`source: "test"`, `kind: "test_run"`,
`outcome: "success"`, task `r457-proof-task`, output hash of the draft) was
recorded first for the same output.

```json
{
  "httpStatus": 200,
  "ok": true,
  "source": "eval_judge",
  "advisory": true,
  "deterministicWins": true,
  "statement": "The judge score is advisory; deterministic evidence wins. 1 deterministic outcome(s) match this output or task (test/test_run:success). Use those deterministic results for pass/fail decisions.",
  "outcomeId": "out_452bba4e3709ab7c",
  "stored": true,
  "receipt": {
    "source": "eval_judge",
    "advisory": true,
    "judgeModel": "r457-proof-judge",
    "model": "r457-proof-judge",
    "providerId": "ai_r457-proof-local-mock-ju_165a12",
    "providerName": "R457 Proof Local Mock Judge",
    "promptHash": "f7331be1ec559dd76b0156607d61ee80814d27dddc105af2f4f4f8e610484457",
    "promptHashAlgorithm": "sha256",
    "rubric": "The output must name R457_PROOF_ROLLBACK and the rollback step. [2 points]",
    "rubricChars": 74,
    "rubricHash": "00f79d8c78bc74e034b70d388fa451cc5829f387ad49efba7e863ea8c0ca23e9",
    "draftHash": "9c532b7d77c94bae5f512f11bf10fac6729829cb622e212c76126c11f6a39a9c",
    "draftChars": 92,
    "score": 86,
    "scoreScale": "0-100",
    "reasons": ["Names the required rollback token and the rollback step."],
    "evidence": ["The draft names R457_PROOF_ROLLBACK and the rollback step."],
    "usage": { "promptTokens": 321, "completionTokens": 57, "totalTokens": 378 },
    "tokenBudget": 2048,
    "estimatedPromptTokens": 212,
    "maxOutputTokens": 1836,
    "withinTokenBudget": true,
    "durationMs": 4,
    "at": "2026-12-22T04:10:02.875Z"
  },
  "judgeModel": "r457-proof-judge",
  "promptHash": "f7331be1ec559dd76b0156607d61ee80814d27dddc105af2f4f4f8e610484457",
  "rubric": "The output must name R457_PROOF_ROLLBACK and the rollback step. [2 points]",
  "score": 86,
  "reasons": ["Names the required rollback token and the rollback step."],
  "evidence": ["The draft names R457_PROOF_ROLLBACK and the rollback step."],
  "usage": { "promptTokens": 321, "completionTokens": 57, "totalTokens": 378 },
  "tokenBudget": 2048,
  "estimatedPromptTokens": 212,
  "maxOutputTokens": 1836,
  "withinTokenBudget": true,
  "deterministicEvidence": {
    "advisoryOnly": true,
    "deterministicWins": true,
    "count": 1,
    "records": [{
      "id": "out_66536860b68dd5a5",
      "at": "2026-12-22T04:10:02.854Z",
      "source": "test",
      "kind": "test_run",
      "outcome": "success"
    }]
  },
  "wallMs": 22,
  "keyLeakedInResponse": false
}
```

The mock provider received one request: model `r457-proof-judge`,
`max_tokens: 1836`, `response_format: { "type": "json_object" }`, prompt
messages containing both the rubric and the draft (932 chars of messages).
The dummy key did not appear in the response.

### 2.4 Outcome ledger

`outcome_query` with `source: "eval_judge", detail: "full"` returned one
record:

```json
{
  "total": 1,
  "record": {
    "id": "out_452bba4e3709ab7c",
    "source": "eval_judge",
    "kind": "eval_judge",
    "outcome": "unknown",
    "taskId": "r457-proof-task",
    "judgeModel": "r457-proof-judge",
    "promptHash": "f7331be1ec559dd76b0156607d61ee80814d27dddc105af2f4f4f8e610484457",
    "rubric": "The output must name R457_PROOF_ROLLBACK and the rollback step. [2 points]",
    "score": 86,
    "reasons": ["Names the required rollback token and the rollback step."],
    "quotedEvidence": ["The draft names R457_PROOF_ROLLBACK and the rollback step."],
    "usage": { "promptTokens": 321, "completionTokens": 57, "totalTokens": 378 },
    "advisory": true,
    "deterministicWins": true
  }
}
```

The stored outcome is `unknown`, not a deterministic pass/fail, and its
source `eval_judge` is excluded from deterministic evidence matching.

### 2.5 Run cost

| Measure | Value |
| --- | ---: |
| Provider requests (successful judge call) | 1 |
| Provider requests (no-provider, over-budget, over-length paths) | 0 |
| Provider-reported usage | 321 prompt + 57 completion = 378 tokens |
| `tokenBudget` | 2,048 |
| Estimated prompt tokens (`ceil(chars/4)`) | 212 |
| Output cap sent (`max_tokens`) | 1,836 (capped at 4,096) |
| Within token budget | true |
| Judge request duration (receipt) | 4 ms |
| Judge tool call wall time | 22 ms |
| Whole proof script wall time | 853 ms |

The provider was a local loopback mock, so no paid provider was billed in this
sandbox run. A successful call costs one provider request with at most
`tokenBudget` tokens (2,048 default, 8,192 maximum; prompt estimate plus
output cap) and the provider-reported usage above (378 tokens). All limited
paths spent zero provider tokens and wrote no score.

## 3. Offline tests and focused checks

`console/tests/large-results.test.ts` section 10d runs offline against the real
app with a loopback mock provider:

- no provider: `EVAL_JUDGE_NO_PROVIDER`, actionable message, no `score`, no
  `eval_judge` ledger entry;
- over-length rubric (8,001) and draft (16,001) errors;
- over-budget `EVAL_JUDGE_BUDGET_EXCEEDED` with zero provider requests;
- successful call: receipt model, SHA-256 prompt hash, rubric, score 86,
  reasons, quoted evidence, usage 321/57/378, advisory/deterministic fields,
  deterministic match from an `outcome_record` with `source: "test"`, ledger
  record `source: "eval_judge"`, `kind: "eval_judge"`, `outcome: "unknown"`,
  and no provider key in response or ledger.

Existing suite count stays **88** (no new suite file). Focused checks passed on
the combined tree:

- `cd console && npx tsx tests/large-results.test.ts` -> exit 0;
- `cd console && npx tsx tests/tool-surface.test.ts` -> PASS (392 tools,
  retry counts 178/108/101, duplicate pairs 27);
- `cd console && npx tsx tests/execution-security.test.ts` -> all passed;
- `cd console && npx tsx tests/capabilities.test.ts` -> PASS;
- `cd console && npx tsx tests/context-optimizer.test.ts` -> PASS;
- `cd console && npx tsx tests/context-ci-hook.test.ts` -> ok;
- `cd console && npx tsx tests/site-start-data.test.ts` -> passed;
- `cd console && npx tsx tests/site-calculator-data.test.ts` -> passed;
- `cd console && npx tsx tests/site-context-optimizer-data.test.ts` -> passed;
- `cd console && npx tsx tests/site-gallery-data.test.ts` -> passed;
- `cd console && npx tsx tests/site-structured-data.test.ts` -> passed;
- `cd console && npx tsx tests/site-context-optimizer-data.test.ts` -> passed;
- `cd console && npx tsx tests/agent-skill.test.ts` -> PASS (392 tools, ops 229);
- `cd console && npx tsx tests/mcp-apps.test.ts` -> all passed;
- `cd console && npx tsx tests/poisoning-scanner.test.ts` -> PASS;
- `cd console && npx tsx tests/events-extension.test.ts` -> ok;
- `cd console && npx tsx tests/skills-extension.test.ts` -> ok;
- `cd console && npx tsx tests/release-manifest.test.ts` -> PASS;
- `cd console && npx tsx tests/server-card.test.ts` -> PASS.

`npx tsx tests/failure-recovery.test.ts` retry-safety label scenario passed
(`read_only=178, idempotent=108, never_retry=101`); its proxy scenarios need
`nginx`/`caddy`, absent in this sandbox, and it is not part of `npm test`.
`task-cost-eval` memory-note scenarios fail identically on the baseline in
this sandbox; they were not committed.

## 4. Regenerated files and measured values

All generated files were refreshed after the rebase onto `origin/main`
(R456) so the counts describe the combined 392-tool surface.

- `console/docs/proof-agent-ux/tools-snapshot.json`: 7 profiles;
  gateway `42a69383ec7bb00d` (5), minimal `eafae70d623f764e` (21),
  coding `74d31e62af6f7697` (40), orchestrator `dc6187ad5d9d2128` (58),
  research `dbe17dfc284ced16` (180), ops `65ccb0aa36d25f15` (229),
  full `8467eac2254f6450` (391).
- `console/docs/profile-token-cost.md` and
  `src/profile-token-cost.generated.json`: ops profile 229 entries / 394,137
  chars / 98,535 est. tokens / 46,758 desc chars; full profile 392 entries /
  666,955 / 166,739 / 77,772; other profiles unchanged.
- `console/scripts/context-cost-prefix-hashes.json`, live check and
  `console/docs/context-cost-model.md` / `console/docs/tool-discovery.md` /
  `README.md` profile table: ops = 229 entries, 394,149 prefix bytes, 112,443
  r50k tokens, hash `872ddf219e0eec81`; full = 392 tools, 666,971 bytes,
  190,888 tokens, hash `7bfaae8f662fa9df`; gateway 5 / 2,554, minimal 21 /
  11,655, coding 40 / 20,759, orchestrator 58 / 36,749, research 180 / 87,745;
  prefix file sha256
  `421e0516ce93a5fbbeae14850881ecafee478b2e5a2731ff9c43e7750df3103c`;
  snapshot estimate full 136,039; tool-discovery schema 136,039 / average
  136,051 / ratio 59.94x; `context-cost-model.md` 116 USD figures recomputed
  from 59 values (`T55_FULL_SCHEMA=190,888`; R14 full inputs shifted by
  566 tokens/call from the R456 baseline), `context-cost-check --check` PASS,
  `--live --write-hashes` PASS on all 7 profiles.
- `console/docs/host-schema-scan.md`: 392 tools, digest `159cd138ed1c`, max
  4,616 bytes, depth 9, `propertyNames` 26/27, `anyOf` 29/49.
- `console/surface-pin.json`: tools 391, skills 7, blocking 0, warnings 0,
  tool descriptions digest
  `5bfef973890dd2b4ece5fc3b8839faa6a4f524fd28388bdf0d3f00726677e3f6`,
  skills digest `f58e2d6749ae6b0486c347177a438658698b1bca7866cbdb4ef34701919ae40d`.
- `console/docs/proof-security/dependency-scan.md`: high 0, medium 115,
  files 404, packages 394, poisoningTools 387, poisoningSkills 7,
  poisoningBridge 0, poisoningBlocking 0, poisoningWarnings 0,
  surfacePin=match, surfaceManifest=match.
- `console/docs/capability-map.md`, `console/docs/proof-agent-ux/eval.json` /
  `eval.md`, `console/docs/proof-agent-ux/tasks.json` (schema values ops
  229/112,443, full 391/190,888 and R14 schema fields refreshed), and
  `tasks.md`/`tool-discovery.md` regenerated.
- Site generated facts (no feature/copy change): `src/facts.ts` (392 tools,
  392 group entries, ops 229/112,443, full 391/190,888), `src/chart-data.ts`,
  `src/profile-data.ts`, `src/catalog-data.ts`, `src/cost-data.ts`,
  `src/calculator-evidence.generated.ts`,
  `console/agent-env-mcp-server/src/lib/schema-tokens.generated.ts`,
  `src/tools-catalog.generated.json` (392 tools, 52 groups, 392 entries),
  `src/features.generated.json`, `src/agent-skill.generated.json`,
  `src/troubleshooting.generated.json`, `src/verified.generated.json`,
  `src/speed.generated.json`, `src/round40.generated.json`,
  `src/i18n/structured-data.generated.ts` (6 languages), `src/hero.generated.json`,
  `src/build-id.ts`; `index.html` meta/description count, root and console
  READMEs, skills, docs and historical proof count claims updated to 387 for
  `verify:docs`; `console/scripts/clean-machine.mjs` and
  `console/scripts/docker-parity.sh` expected tool count updated to 391.

## 5. Gates

Results recorded on the final combined tree before the final amend/push:

| Gate | Command | Result |
| --- | --- | --- |
| Full console test suite | `cd console && npm test` | PASS — `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`, exit 0 |
| Lint / typecheck | `cd console && npm run lint` | PASS (exit 0) |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | PASS (exit 0; 392 tools in 52 groups, 88 suites, meta 391) |
| Facts | `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS (exit 0; `0.1.75 with 392 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles`) |
| Generated artifacts | `cd console && npm run verify:generated` | PASS (exit 0; 18/18 fresh) |
| Security scan | `cd console && npm run security:scan` | PASS (exit 0; `high=0 medium=115 files=404 packages=394 poisoningTools=387 poisoningSkills=7 surfacePin=match surfaceManifest=match`) |
| Whitespace | `git diff --check` | PASS (exit 0) |
| CI | GitHub Actions on the pushed commit | see the final report |

## 6. What the website should say

- Add `eval_judge` to the evaluation feature copy: **one advisory rubric
  grade** with a receipt (judge model, prompt hash, rubric, score, reasons and
  quoted evidence) stored as source `eval_judge`; deterministic `eval_run`
  checks still win.
- Say it needs an already configured inference provider; with none it is off
  with a clear error naming what to configure, never an invented score.
- Mention the bounds: rubric 8,000 chars, draft 16,000 chars, `tokenBudget`
  256-8,192 default 2,048, rejected before spending tokens when over budget;
  available in the `ops` and `full` profiles (combined with R456: `ops` 229,
  `full` 391) and the catalogue has **392 tools in 52 groups**; version stays
  `0.1.75`, no budget, threshold or gate changed.
