# R386 — next round-35 task (upstream auth URL binding)

**Task number:** **T124** (research row T124 / R371; requested delivery number R386).

- `console/agent-env-mcp-server/src/federation/store.ts`: accept uppercase env-var names after `env_var_missing:` in stored failure validation; next read no longer quarantines `upstreams.json`.
- `console/tests/resilience.test.ts`: probe suite covers that failure, bound auth, unbound, mismatch, malformed JSON and recovery; no request or secret on failure.
- `console/docs/upstream-probes.md`: migration to JSON env-var-to-URL binding; old `auth_not_bound` removed; no fallback. Research: `console/docs/research/r386-auth-url-binding.md`.
- Gates PASS: `npm test` (88), resilience, lint, build, i18n:gate, security:scan, verify:generated, context-cost, check:facts, verify:docs, memory, startup, recall gate (5327 chunks). Other-chat `rag-lexicon.ts` absent; untouched.
- No proposal; T125–T128 remain.
- CI run 50619414792: 20/21; Operator console hit RAG cap. This push condenses docs and uses main's 1500 proof chunk cap fix; expect green.
