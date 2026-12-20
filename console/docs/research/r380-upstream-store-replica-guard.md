# R380 / T122 — upstream store replica visibility guard

**Date:** 2026-12-20
**Task:** T122 (round 35 research, planned as R369; shipped as R380)
**Scope:** guard cross-replica visibility of the federation upstream store. No tool count, group count, prefix hash, threshold, gate, workflow or federation limit changed.

## What changed

- `console/tests/restart-continuity.test.ts`: added `runFederationUpstreamReplicaTests()` in the existing suite. Two `UpstreamStore` instances share one home. Instance B sees instance A's create, update, disable and delete on its next operation without a restart. A concurrent delete by A wins over B's in-flight probe, and the deleted record is not resurrected. The 10-record cap applies across both instances. A canary secret value does not appear on disk or in B's `list()` / `publicCatalog()` responses; only the env-var name and auth metadata are stored.
- `console/agent-env-mcp-server/src/federation/store.ts`: clarified the store header comment. Every operation re-reads the persisted file; writes stay atomic and locked.

## Why no runtime change was needed

R361 already changed `latest()` to re-read the persisted file on every store operation, after acquiring the shared file lock for writes. That fixed the R358 residual risk where another replica did not see a change until reload or restart. R380 adds the missing two-instance guard and concurrent-delete check so that rule cannot regress.

## Result

- No new suite file, so the total stays 88.
- The proof is in `console/docs/proof/r380-round35-next.md`.
