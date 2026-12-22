# Model-graded rubric evaluation: `eval_judge` (R457 / T182)

`eval_judge` is an advisory model-graded evaluation tool in the existing
`evaluation` group (available in the `ops` and `full` profiles). It complements
the deterministic `eval_run`: the caller supplies a rubric and a draft output,
the server sends them to an already configured inference provider through the
existing `ai_complete` provider path, and the result records a judge receipt
and an outcome ledger entry whose source is `eval_judge`.

## What it returns

The response includes:

- `source: "eval_judge"`, `advisory: true` and `deterministicWins: true`;
- a `statement` that says plainly that the judge score is advisory and lists
  the deterministic evidence found for the same output or task;
- `deterministicEvidence` with the matching deterministic records (sources
  `test`, `eval`, `audit`, `verify`, `verification`, `ci`, `gate`, `check`
  matched by `taskId`, `runId` or a draft/output hash), or a clear note that
  none matched and `eval_run` should be used for pass/fail decisions;
- `receipt` with `judgeModel`, `model`, `providerId`, `providerName`,
  `promptHash` (SHA-256), `rubric`, `rubricHash`, `draftHash`, `score` on the
  0-100 scale, `reasons`, `evidence` (quoted from the draft), `usage`,
  `tokenBudget`, `estimatedPromptTokens`, `maxOutputTokens`,
  `withinTokenBudget`, `durationMs` and `at`;
- `outcomeId`, `stored` and the outcome ledger file path. The stored outcome
  uses `source: "eval_judge"`, `kind: "eval_judge"` and `outcome: "unknown"`,
  so it is never counted as a deterministic pass or fail.

## Parameters and bounds

All seven parameters are flat:

| Parameter | Required | Bound |
| --- | --- | --- |
| `rubric` | yes | 1-8,000 characters |
| `draft` | yes | 1-16,000 characters |
| `tokenBudget` | no | integer 256-8,192, default 2,048 |
| `providerId` | no | up to 80 characters; defaults to the active default provider |
| `model` | no | up to 160 characters; defaults to the provider model |
| `taskId` | no | up to 120 characters; used to find deterministic evidence |
| `runId` | no | up to 80 characters; used to find deterministic evidence |

The prompt is estimated as `ceil(characters / 4)` of the exact system and user
prompt. The call is rejected before any provider request when the estimated
prompt tokens plus the 128-token minimum output exceed `tokenBudget`. The
output cap sent to the provider is the smaller of the remaining budget and
4,096 tokens. A rubric or draft over its character limit returns
`EVAL_JUDGE_RUBRIC_TOO_LONG` or `EVAL_JUDGE_DRAFT_TOO_LONG` without calling
the provider. An over-budget request returns `EVAL_JUDGE_BUDGET_EXCEEDED` with
the estimated prompt tokens and the limit.

## No provider is off, never invented

When no usable inference provider is configured, `eval_judge` returns
`EVAL_JUDGE_NO_PROVIDER` with a clear message naming what to configure:
`ai_provider_list`, a saved key in Settings > Secrets or `secret_set`, or the
provider environment variable (for example `GEMINI_API_KEY` for the built-in
Gemini provider or `OPENAI_API_KEY` for OpenAI). No score is produced, no
provider request is made and no outcome is written. It never fabricates a
score and never silently skips the call.

The tool does not accept an API key argument, does not read a key from a file
or environment in its own code, and resolves the key only through the existing
`InferenceProviderStore` provider settings and encrypted secret store. Provider
keys are not echoed in the response or the outcome ledger.

## Annotations and side effects

`eval_judge` has `readOnlyHint: false` (it spends provider tokens and writes an
outcome), `destructiveHint: false`, `idempotentHint: false` (a new provider
call each time) and `openWorldHint: true` (it calls the configured provider).
It is not a deterministic test: use `eval_run` for commands with exit codes,
and keep deterministic results as the authority for pass/fail decisions.

## Errors

| Code | Meaning |
| --- | --- |
| `EVAL_JUDGE_NO_PROVIDER` | No usable provider or key is configured; no score produced |
| `EVAL_JUDGE_RUBRIC_EMPTY` / `EVAL_JUDGE_RUBRIC_TOO_LONG` | Rubric is empty or over 8,000 characters |
| `EVAL_JUDGE_DRAFT_EMPTY` / `EVAL_JUDGE_DRAFT_TOO_LONG` | Draft is empty or over 16,000 characters |
| `EVAL_JUDGE_BUDGET_EXCEEDED` | Estimated prompt plus minimum output exceeds `tokenBudget`; no provider tokens spent |
| `EVAL_JUDGE_PROVIDER_ERROR` | The configured provider call failed; no outcome recorded |
| `EVAL_JUDGE_RESPONSE_INVALID` | The judge did not return a valid JSON score, reasons and evidence; no score recorded |

See [operator-runbook.md](operator-runbook.md) for provider configuration and
[tool-discovery.md](tool-discovery.md) for the `ops` and `full` profile costs.
