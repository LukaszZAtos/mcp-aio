# R221 / G7 frozen blind set — proof

- Task: R221 / T2 (gap G7 from `console/docs/research/round23-2026-12.md`), Path B round 27.
- Frozen set: `console/scripts/agent-ux-r221-blind-queries.json` — 72 search queries (60 task + 6 consumer no-tool + 6 out-of-catalog; 12 per language; six role profiles; easy/medium/hard; 5 search query types + no-tool; 9 typos or missing diacritics) and 10 task-chain scenarios.
- SHA-256: `8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33` in `console/scripts/agent-ux-r221-blind-queries.json.sha256`.
- Frozen before first run: committed as `5ed36687` before the first measurement; the runner verifies the checksum before any work.
- Runner: `console/scripts/agent-ux-r221-blind.mts` — reuses `scripts/lib/agent-ux-control.mts` (existing control harness on the `tools/list` snapshot) and the real-server JSON-RPC path from `scripts/agent-ux-eval.mts`.
- Existing sets, thresholds and ranking rules: untouched. No ranking or description fix was made. No new MCP tools. Version stays 0.1.72; 397 tools in 53 groups, 88 suites, 7 profiles.

## First-run measurement (2026-12-18, after commit `5ed36687`)

Search (72 queries, snapshot catalog, limit 5, no tuning):
- top-1: 0.583 (42/72)
- top-3: 0.681 (49/72)
- MRR: 0.635
- no-tool: 11/12 (consumer 6/6, out-of-catalog 5/6)
- misses: 30
- average search tokens: 215; max: 349

Task chains (10 scenarios, real server, `full` profile):
- task success: 6/10 (0.600)
- steps and verify checks: 47/53
- passed: r221-t1, r221-t2, r221-t3, r221-t8, r221-t9, r221-t10
- failed checks (tool calls returned ok, scenario assertion shape wrong): r221-t4 (`env_check` returns `ok`, not `count`), r221-t5 (`rag_search`, `rag_collections` have no top-level `count`), r221-t6 (`rag_search` no top-level `count`), r221-t7 (`memory_list` omits note text). The frozen set was not edited; the 6/10 first-run number stands.

First-run miss classes (documented in `console/docs/research/round23-g7-blind-set.md`, not fixed): environment/tool version questions 4; recent commits/branch history 4; workspace secret search 5; workspace RAG indexing 4; RAG text ingest 5; read a file without changing it 2; time question with location context 2; other single misses 4.

Reports written:
- `console/docs/research/round23-g7-blind-set.md` (method, first-run numbers, limitations, English)
- `console/docs/proof-agent-ux/r221-blind.json` and `console/docs/proof-agent-ux/r221-blind.md` (runner output; first run stored as `firstRun`)
- `console/CHANGELOG.md` entry under 0.1.72

## Gates (all exit 0)

- `npm run lint` in `console/`: exit 0 (`tsc --noEmit`).
- `npm run build` in `console/`: exit 0 (client and server built).
- Full `npm test` in `console/`: `TEST_EXIT=0` (all suites passed, including R211 release manifest and R103 host smoke).
- `npm run security:scan` in `console/`: exit 0; high=0 medium=78 files=297 packages=394.
- `npm run check:facts` at root: exit 0; `facts match: 0.1.72 with 397 tools in 53 groups, 88 test suites, 7 client profiles (github main)`.
- `npm run verify:docs` in `agent-env-mcp-server/`: exit 0; every link resolves, every anchor exists, every number matches the registry.
