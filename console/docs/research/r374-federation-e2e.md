# R374 / T120 — offline federation end-to-end guard

**Date:** 2026-12-20
**Task:** T120 (round 35 research, planned as R367; shipped as R374)
**Scope:** test-only guard in the existing `console/tests/execution-security.test.ts` suite. No product behavior, tool name or count, threshold, prefix hash, gate, workflow or federation limit changed.

## What changed

Added `testR374FederationEndToEnd()` to the existing execution-security suite. It starts the real app with a test-only `upstreams` store option (injected resolver and transport, no network) and drives the full steps 3–6 flow through the HTTP gateway:

- Three fake upstreams are registered, then probed: `alpha` returns a duplicate tool name (`alpha__lookup`, `alpha__lookup__2`), `beta` returns `beta__echo`, and `gamma` returns a list of sixteen entries so the 15-tool server cap rejects it as degraded `context_budget`.
- Probing, degraded and disabled records stay hidden from `tool_search`, `tool_describe`, `tool_dispatch` and Code Mode `mcp.search`/`mcp.call`; ready tools are visible in all four paths.
- The ready duplicate name resolves to `alpha__lookup__2` and dispatches once. `tool_dispatch` and Code Mode results carry the `upstream:<namespace>` untrusted marker, redact the upstream credential canary and neutralise a prompt-injection sample.
- The canary is absent from all RPC responses, captured logs and files under the isolated test home. Ready catalog totals match the two ready upstreams, and the measured federation context cost stays inside the 600/4,000/8,000/10,000 limits.
- The budget guards check the 600/4,000/8,000/15/30 caps and the static `382/52` surface and 7 context prefix hashes.

## Result

- No new suite file, so the total stays 88.
- The proof is in `console/docs/proof/r374-round35-next.md`.
