# R495: loop guard addressed by redacted tokenRef

## Problem

`GET /api/operator/loop-guard` returns entries keyed by `tokenRef` =
`shortTokenLabel(tokenId)` (for example `tok_1a2b3c4d`). `TokenLoopGuardPanel`
sent that ref as the `:tokenId` path parameter for:

- `GET /api/operator/loop-guard/:tokenId`
- `PUT /api/operator/loop-guard/:tokenId`
- `POST /api/operator/loop-guard/:tokenId/evaluate`
- `POST /api/operator/loop-guard/:tokenId/reset`

Every `TokenLoopGuard` method then called `shortTokenLabel(...)` on the ref
again. The guard read and wrote `tok_<hash of "tok_1a2b3c4d">`, a second bucket
that the live `tools/call` path (keyed by `shortTokenLabel(loopTokenId)`) never
reads. Toggling `enabled`, changing thresholds or resetting a tripped token
from the console silently did nothing to the token that was actually looping.

## Fix

`resolveTokenLoopRef(tokenIdOrRef)` in
`console/agent-env-mcp-server/src/lib/token-loop-guard.ts`:

- matches the operator ref shape `^tok_[0-9a-f]{8}$` and returns it unchanged;
- hashes anything else with `shortTokenLabel`.

`TokenStore` issues token ids shaped `tok_<10 hex>`, so a real token id never
matches the ref shape. `hasConfiguredPolicy`, `getPolicy`, `setPolicy`,
`checkBeforeCall`, `recordCallResult`, `getStatus` and `resetToken` all resolve
through this helper.

## Verification

- `npx tsx tests/token-loop-guard.test.ts` passes, including new section 2b:
  `getStatus`, `resetToken` and `setPolicy` called with the snapshot `tokenRef`
  read and clear the same bucket as the raw token id, and no second entry is
  added to `snapshot()`.
- `npx tsc --noEmit -p tsconfig.json` passes.
- `console/docs/proof/` is ignored; add this file with `git add -f`.
