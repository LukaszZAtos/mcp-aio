# R496: stale team memory proposal refused on approval

## Problem

`TeamMemoryGovernanceStore.reviewProposal` (E3 team memory governance) approved a
pending proposal by writing `proposal.value` with `memoryStore.set(..., 'overwrite')`.
The proposal already recorded `beforeSha256`, the hash of the note value at
proposal time, and the server response exposes it, but approval never checked
it. If the note changed while the proposal waited (a maintainer direct write or
another approved change), approving the stale proposal silently overwrote the
newer value.

## Fix

On `decision: 'approve'`, `reviewProposal` now reads the current note via
`memoryStore.get(proposal.key)` and compares `sha256(current.value)` with
`proposal.beforeSha256` (missing note hashes as `null`). On mismatch it returns
`409` with code `proposal_base_changed` and does not modify the note or the
proposal status; the proposal stays pending so the author can re-queue against
the new value, or a reviewer can reject it. The route passes the full
`stores.memory` store (`get` and `set`).

## Verification

- `npx tsx tests/team-memory-policy.test.ts` passes, including new section 4b:
  a proposal from a contributor is approved with 409 `proposal_base_changed`
  after a direct write changed the note, the newer value stays in memory, the
  proposal remains pending and can still be rejected.
- `npx tsc --noEmit -p tsconfig.json` passes.
- `console/docs/proof/` is ignored; add this file with `git add -f`.
