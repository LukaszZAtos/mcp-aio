# R384 / T123 — upstream probe failure taxonomy guard

**Date:** 2026-12-20
**Task:** T123 (round 35 research, planned as R370; shipped as R384)
**Scope:** document and guard the sanitized probe failure codes. No tool count, group count, prefix hash, threshold, gate, workflow or federation limit changed.

## What changed

- `console/docs/upstream-probes.md`: added the probe failure code table and corrected the auth binding text to the actual code (`auth_unavailable`, plus `env_var_missing:<VAR>`). The table covers redirect, timeout, oversize body/list, list entries, TLS, invalid JSON, HTTP failure, SSRF block, auth binding and the disabled/tools/catalog/budget cases.
- `console/tests/execution-security.test.ts`: added `testR384ProbeFailureTaxonomy()` in the existing suite. It checks the exact reason code for each case, asserts one request to the first origin and zero to the redirect target, checks auth stays on the first origin, keeps the 5 MiB body / 1 MiB list / 500 entries / 10 s and 30 s timeout caps, and checks no canary secret or path appears in any result.

## Why no runtime change was needed

The R361/R365 probe code already returned these codes through `classifyProbeError` and the auth guard. R384 adds the missing exact-code regression and the documented table so the codes stay stable.

## Result

- No new suite file, so the total stays 88.
- The proof is in `console/docs/proof/r384-round35-next.md`.
