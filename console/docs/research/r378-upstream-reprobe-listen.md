# R378 / T121 — real-listen upstream reprobe guard

**Date:** 2026-12-20
**Task:** T121 (round 35 research, planned as R368; shipped as R378)
**Scope:** wire the post-listen upstream reprobe through one exported helper in `console/server.ts` and cover the real listen path in the existing `console/tests/restart-continuity.test.ts` suite. No tool name or count, threshold, prefix hash, gate, workflow or federation limit changed.

## What changed

- `console/server.ts`: added `listenWithUpstreamReprobe(server, port, host, upstreams, onListening?)`. `startServer` now uses this helper, so the real listen callback calls `stores.upstreams.reprobeEnabled()` in the background and never waits for the probe.
- `console/tests/restart-continuity.test.ts`: added `runFederationUpstreamListenReprobeTests()`. It seeds one ready stable record, one enabled record whose description drifts, and one disabled record, then creates the real app and real HTTP server with an injected fake transport.
- The test holds the fake probe on `tools/list`, waits for one background probe per enabled record, and checks that `/api/health` answers while both probes are held. It then releases the hold and checks that the stable record keeps its pin and resolved names, the changed record stays degraded with the old pin and pending digest, the disabled record is skipped, and the store file version stays 1.

## Result

- No new suite file, so the total stays 88.
- The proof is in `console/docs/proof/r378-round35-next.md`.
