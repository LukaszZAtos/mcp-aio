# R483 — Opt-in project instincts (ECC rollout point 4)

**Date:** 2026-12-23. **Version:** 0.1.75; 397 tools in 53 groups, 88 suites,
7 client profiles, 20 hosts. **Base:** `main` at `9928abbd` (R482 plus helper
cleanup). **Scope:** ECC rollout point 4 from `integrations/skill-catalog/README.md`
(inspired by `affaan-m/ECC` pinned `88e768f5966094ce7ee163d205ce61c0a566ae31`).
Thresholds (675 ms, p95 5%), budgets (102 400 B gzip, 100 kB main JS), version
0.1.75 and the existing profiles are unchanged; the five new tools live in the
new `instincts` group of the `full` profile (397 tools in 53 groups, 400
registry entries).

## What was added

- `console/agent-env-mcp-server/src/store/instincts.ts` — `InstinctStore`,
  `evaluateInstinctPromotion`, `publicInstinct`; small records with
  `trigger` max 200 chars, `action` max 500, `confidence` 0..1,
  `evidence: {successes, failures}`, `source` (`session`/`eval`/`manual`),
  `status` (`candidate`/`promoted`), timestamps and an opaque project id.
- `console/agent-env-mcp-server/src/tools/instincts.ts` — `instinct_save`,
  `instinct_list`, `instinct_toggle`, `instinct_review`, `instinct_delete`.
- `context_optimizer` (`action: "pack"` + optional `projectId`) injects only
  promoted instincts for the caller's owner and explicitly enabled project.
- Console endpoints in `console/server.ts`: `GET /api/instincts`,
  `POST /api/instincts`, `POST /api/instincts/toggle` (`admin`),
  `POST /api/instincts/review` (`memory:read`), `DELETE /api/instincts/:id`
  (`memory:write`); all use `requireScope`, `sendRedactedJson` and
  `Cache-Control: no-store`.
- `redactPersonalData` added to the existing redaction module (secrets use the
  existing redactor / `SecretStore.rawValues()`, then e-mail and phone
  placeholders).

## Opt-in and promotion gate

Both switches are required: operator `AGENT_ENV_INSTINCTS_ENABLED=1` (default
off) and an explicit project toggle by the owner (default off).
`AGENT_ENV_INSTINCT_HOOKS_ENABLED` is off by default and hooks are not wired.
With either switch off, `instinct_save` is refused and
`activeForPrompt` / `context_optimizer` inject nothing.

Promotion is computed from the stored counts only, never from an agent opinion
or from any model call. `confidence` is the two-sided 95% lower Wilson bound
from the existing `wilsonLowerBound` helper (reused from `console/agent-env-mcp-server/src/store/promotions.ts`,
the same metric used by `skill_reliability` / the reliability gate), over
`successes / (successes + failures)`. Promotion requires `successes >= 5` and
`lowerBound > 0.5`; otherwise the row is `candidate` and is not injected.

## Real run (offline, local temporary state, no network or model call)

Command (from `console/`):

```sh
npx tsx tests/instincts.test.ts
```

Observed result:

```text
PASS instincts tests (opt-in, Wilson promotion, isolation, redaction, delete, limits, tools, injection, endpoint)
```

The test makes the following real assertions against the store, MCP tool
handlers, `context_optimizer` and a live local HTTP app:

| Scenario | Result |
| --- | --- |
| Default state | Master/project opt-in off: `save` rejected, `activeForPrompt` empty, no `instincts.json` written |
| Field limits | `trigger` 201 chars and `action` 501 chars rejected before storage |
| Candidate below threshold | 4 successes / 0 failures: lower bound 0.5101 but `min_successes` fails → `status: "candidate"`, not in prompt block, `context_optimizer` contributes 0 instinct items |
| Promotion after 5 successes | 5 / 0: lower bound 0.5655 (`> 0.5`) → `status: "promoted"`, appears in `activeForPrompt` and `context_optimizer` package |
| Rejection after failures | 5 / 10: lower bound 0.1518 (`<= 0.5`) → `status: "candidate"` with reason `low_confidence...`, leaves `activeForPrompt`; review shows `eligible: false`; 5 / 1 would fail too (0.4365) |
| Isolation | Owner B with the same project id sees 0 rows, cannot delete A's row, and `context_optimizer` for B contributes 0; project B for owner A sees 0 |
| Redaction | Secret token, `jan.kowalski@example.com` and `+48 600 700 800` are absent from the response and the on-disk file; `[REDACTED:email]` / `[REDACTED:phone]` appear |
| Real deletion | `delete` returns true for the owner and false for another owner; the id and action text disappear from the file |
| Memory limits | With `maxPerProject: 2`, the oldest/weakest p1 row is evicted; with `maxGlobal: 3` a further save evicts and `listAll` stays at 3 |
| MCP tools | All five tools registered; disabled master refuses writes; `instinct_toggle` reports `hooksEnabled: false`; `instinct_list`/`instinct_review`/`instinct_delete` work and cross-owner delete is false |
| Console API | Before toggle `POST /api/instincts` returns 403 with `Cache-Control: no-store`; after admin toggle returns 201 `promoted`; a second user lists 0 and gets 404 on delete; owner lists 1 and delete returns 200 with 0 after; e-mail is redacted; disk has no raw row after delete |

Other checks run for this change:

- `cd integrations/skill-catalog && .venv/bin/python -m unittest discover` — `Ran 119 tests ... OK`
- `cd console && npm run lint` — exit 0 (`tsc --noEmit`)
- `cd console && AGENT_ENV_TOOL_TIMEOUT_MS=30000 npm test` — exit 0; all suites passed, last line `PASS instincts tests (opt-in, Wilson promotion, isolation, redaction, delete, limits, tools, injection, endpoint)` (the local shared VM needed a higher tool timeout for slow fsync; CI runs with the default)
- `cd console && npm run verify:generated` — `PASS verify:generated: 22/22 artifacts fresh`
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — `facts match: 0.1.75 with 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles`
- `cd console && npm run security:scan` — `high=0 medium=123 files=464 packages=391 poisoningTools=397 poisoningSkills=7 poisoningFindings=3 poisoningExempted=3 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`
- `cd console && npx tsx scripts/context-cost-check.mts --check` — `PASS context cost check: 116 USD figures ... match 59 recomputed values within $0.01`
- `cd console && npx tsx scripts/context-cost-check.mts --live` — `PASS live prefix check: 7 profiles ... tokens match the profile table within 1 token, hashes match ...`
- `cd console && npx tsx scripts/profile-token-cost.mts --write` and `npx tsx scripts/task-cost-eval.mts` — refreshed the 397-tool report and 199,668-token full schema measurement
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0, every link/anchor/number matches the registry
- `git diff --check` — clean

The save path contains no network or LLM call, imports no new dependency, and
the test runs entirely against local temporary directories and a loopback HTTP
listener. Proof filename is gitignored by repository convention and is added
with `git add -f`.
