# R594 Skill Gate Config-Audit, 403 Test, Wilson Thresholds

**Commit**: 08a0d0c9 (2026-12-31T22:38:52.000Z)

## Changes

1. **Config-audit for skill promotion/demotion**: Added `configAudit.record()` calls in
   `console/agent-env-mcp-server/src/tools/promotion.ts` after promotion/demotion decisions.
   Records: actor, actorRole, category, action (promoted/rejected), target, before/after, note.
   Passed `stores.configAudit` to `registerPromotionTools` in `runtime.ts`.

2. **403 test for GET /api/skills/gate**: Added test in `console/tests/console-views.test.ts`
   that calls `GET /api/skills/gate` without `traces:read` scope and expects HTTP 403.

3. **Wilson threshold**: Verified existing tests in `skill-gate.test.ts`:
   - Four good runs → candidate (not promoted, `minimum_successful_runs` check fails)
   - Five good runs → promoted (if all checks pass)
   - Minimum runs: 5, Wilson upper bound: 80%, success rate: 90%

## Files Changed

- `console/agent-env-mcp-server/src/tools/promotion.ts`
- `console/agent-env-mcp-server/src/runtime.ts`
- `console/tests/console-views.test.ts`

## CI Status

- CI: success (34/34 green)
- Deploy: success (production)
- Live check: all 6 languages HTTP 200, 0 your-server.example, build ID matches
