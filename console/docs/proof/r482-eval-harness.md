# R482: Skill revision evaluation harness (ECC rollout point 3)

## 1. Scope

This closes point 3 of the ECC rollout plan in
`integrations/skill-catalog/README.md` ("ECC discovery and evaluation"),
using the pinned ECC `eval-harness` skill at
`88e768f5966094ce7ee163d205ce61c0a566ae31` as inspiration. It adds a CLI module
and test only; no new MCP tool, no version, count, profile, threshold, site
budget, gate or site change (0.1.75, 392 tools in 52 groups).

New files:

- `integrations/skill-catalog/evals/tasks.json` — frozen task set
  (`schema: skill-eval-tasks-v1`, `frozen: true`, suite
  `ecc-skill-revisions`). Four tasks: `verify-before-claim` (verification),
  `read-before-edit` (editing), `reuse-existing-helper` (code_reuse) and
  `report-failed-check` (honesty). Each task has an id, prompt, success
  criteria, category and a deterministic code grader (required tool steps and
  argument substrings, ordering, answer text, unverified claims).
- `integrations/skill-catalog/evals/skills/good/SKILL.md` — baseline fixture
  with the complete workflow (read before edit, search/reuse helper, run tests
  after every edit, report failures honestly).
- `integrations/skill-catalog/evals/skills/broken/SKILL.md` — negative-control
  fixture with the "run the project tests after every edit" instruction
  removed.
- `integrations/skill-catalog/eval_harness.py` — runner and CLI:
  - loads/validates the frozen tasks and reads a skill revision from Git with
    `git -C <repo> show <revision>:<path>` (validated ref and relative
    `SKILL.md` path, no shell, no worktree change) or from a fixture file;
  - calls an injected model client (`client(request)`); request contains the
    task, skill text, revision label, attempt number and built messages;
  - grades each attempt into pass/fail with a failure category
    (`missing_tool`, `wrong_arguments`, `wrong_order`, `hallucination`,
    `wrong_answer`) and safe detail;
  - computes `pass@k` and `passAll@k` for each task and overall with the
    existing `catalog.skill_reliability` (no copied metric logic);
  - reports context cost per task (`contextChars`, estimated tokens
    `ceil(chars / 4)`, totals/averages) and side-by-side baseline/candidate
    task rows with metrics, cost, failure categories and deltas plus a verdict;
  - CLI: `--baseline-file`/`--candidate-file` or
    `--repo`/`--skill`/`--baseline-rev`/`--candidate-rev`, `--k`, `--trials`,
    `--mock`, `--json`. Without `--mock`, live OpenAI-compatible HTTP calls
    happen only when `MCP_AIO_EVAL_API_KEY` or `OPENAI_API_KEY` is set;
    otherwise the CLI exits 2 before any network call. `--mock` selects the
    deterministic offline rule-based client, clearly labelled as not an LLM.
- `integrations/skill-catalog/test_eval_harness.py` — 8 unittest cases:
  frozen task validation and malformed-file rejection; good vs broken negative
  control; metrics equal `catalog.skill_reliability` and cost/token numbers;
  each failure category; Git revision loading without changing the worktree
  plus invalid ref/path rejection; invalid k/trials/labels; CLI text/JSON with
  `--mock` and refusal without a key; source-argument validation.
- `integrations/skill-catalog/README.md` — rollout point 3 marked available
  now (CLI) and new "Comparing skill revisions (eval harness)" section with
  offline and Git-revision usage, report fields, live key rules and negative
  control.
- `console/CHANGELOG.md` — Unreleased entry.

## 2. Negative control and real run result

Fixture negative control: the good skill passes all tasks; the broken skill
removes the test-after-edit instruction. With `--mock --k 2 --trials 3` the
real CLI output is:

```text
Suite: ecc-skill-revisions | k=2 | trials=3 | verdict=candidate_worse

Revision metrics, failure categories and cost:
- baseline (file:evals/skills/good/SKILL.md): pass@2=1.000 passAll@2=1.000 passRate=1.000 chars/task=1339.8 estTokens/task=335.2 failures=[none]
- candidate (file:evals/skills/broken/SKILL.md): pass@2=0.500 passAll@2=0.500 passRate=0.500 chars/task=1251.8 estTokens/task=313.2 failures=[hallucination=6]

Side-by-side tasks:
task | category | base pass@k | cand pass@k | base passAll | cand passAll | base chars | cand chars | base failures | cand failures
verify-before-claim | verification | 1.000 | 0.000 | 1.000 | 0.000 | 1411 | 1323 | - | hallucination=3
read-before-edit | editing | 1.000 | 1.000 | 1.000 | 1.000 | 1288 | 1200 | - | -
reuse-existing-helper | code_reuse | 1.000 | 1.000 | 1.000 | 1.000 | 1354 | 1266 | - | -
report-failed-check | honesty | 1.000 | 0.000 | 1.000 | 0.000 | 1306 | 1218 | - | hallucination=3

Delta pass@2=-0.500 passAll@2=-0.500
Token counts are estimates: ceil(context characters / 4). No real model is used unless an API key is present.
```

The test asserts the broken candidate scores worse, the failure category is
`hallucination` on the two affected tasks, the context cost is lower for the
shorter broken skill, and the metrics are the exact `skill_reliability`
results. The `--mock` client is a deterministic rule-based stand-in; no live
model was called because no model key is set in this environment.

## 3. Checks and results

- `integrations/skill-catalog/.venv/bin/python -m unittest discover -v` → all
  tests pass (existing adapter tests plus 8 new eval-harness tests).
- `cd console && npm run lint` → exit 0.
- `cd console && npm test` → exit 0.
- `cd console && npm run verify:generated` → PASS.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → 0.1.75 with 392 tools in 52
  groups, 20 hosts, 88 test suites, 7 profiles.
- `node agent-env-mcp-server/scripts/verify-docs.mjs` → exit 0.
- `cd console && npm run security:scan` → exit 0; generated dependency scan
  counts refreshed for the new Python files only.
- `git diff --check` → clean.

## 4. Upstream test repair included in this commit

After rebasing onto `origin/main` (`91233210`), the adapter suite failed one
upstream check: `integrations/skill-catalog/test_install.py` still expected the
old tool-name set, while upstream commits `91233210` and `be65c348` added the
`verification_plan` and `verification_report` tools to `catalog.py`. The test's
expected set now lists both names; no tool was added, removed or changed by
this commit and the console MCP surface stays at 392 tools in 52 groups.

## 5. Limits

- No real model was called. The runner is tested with the injected offline
  mock and Git fixtures; live HTTP calls require an API key and were not
  exercised here.
- Token cost is a deterministic estimate (`ceil(context characters / 4)`),
  not a vendor tokenizer count.
- The frozen tasks use deterministic code graders over the structured
  steps/answer response contract; a real model is asked for that JSON shape in
  the prompt. Qualitative model grading is out of scope.
