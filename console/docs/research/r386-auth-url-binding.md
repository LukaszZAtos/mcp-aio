# R386 / T124 — upstream auth URL binding migration and guard

**Date:** 2026-12-20
**Task:** T124 (round 35 research, planned as R371; shipped as R386)
**Scope:** document the URL-bound `AGENT_ENV_UPSTREAM_AUTH_URLS` format and cover bound, unbound, mismatched-host and malformed binding cases offline. No tool count, group count, prefix hash, threshold, gate, workflow or federation limit changed.

## What changed

- `console/agent-env-mcp-server/src/federation/store.ts`: fixed stored-record validation for the sanitized `env_var_missing:<VAR>` failure code. The old validation allowed only lowercase failure text, so an uppercase env-var name in that code made the next store read quarantine `upstreams.json` as corrupt. The validator now accepts the exact env-var name pattern after the `env_var_missing:` prefix. This is a real persistence defect fix.
- `console/tests/resilience.test.ts`: extended `testFederationUpstreamProbeHttp()` in the existing suite. It checks that the missing-value failure survives the next validated read; then a new auth record covers the exact bound URL case, unbound variable, mismatched host, malformed JSON binding and recovery after restoring the exact binding. Failed binding cases return `auth_unavailable`, make no request, and carry no canary secret in response, disk or logs.
- `console/docs/upstream-probes.md`: added the migration note for the single-URL binding: current binding is a JSON object of env-var name to exact normalized URL; malformed, missing, mismatched or stale-slash bindings return `auth_unavailable`; the old `auth_not_bound` name is no longer emitted; there is no fallback to an unbound process variable.

## Result

- No new suite file, so the total stays 88.
- The proof is in `console/docs/proof/r386-round35-next.md`.
