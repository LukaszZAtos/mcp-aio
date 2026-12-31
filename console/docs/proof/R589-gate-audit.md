# R589 audit — tool definition hash gate and approval panel

Date: 2026-12-31. Status: delivered (functional commit f2783bc1, hero refresh bcb6d77a, deploy succeeded, live check PASS, CI run 52984258866 success 34/34).

## What changed

- **Shared canonical definition hash (R589-001)**: `console/agent-env-mcp-server/src/lib/tool-definition-hash.ts` and `console/src/lib/tool-definition-hash.ts` implement the same pure SHA-256 `mcp-aio/tool-definition-hash/v1` over `name`, `description`, `title`, `inputSchema`, `outputSchema` and `annotations`. Object keys are sorted recursively and whitespace in strings is normalized (CRLF/LF, runs collapsed, trimmed); key order and whitespace do not change the hash. Per-field digests drive `changedFields` (`name`, `description`, `title`, `annotations`, `inputSchema`, `outputSchema`).
- **Server fail-closed gate (R589-002)**: the definition hash gate is always on for tools (`metadataMode = subjectKind === 'tool'`). `inspectSubject` rejects a call whose hash differs from the approved hash with `TOOL_DESCRIPTION_APPROVAL_REQUIRED`, message `definition hash <short> does not match approved <short> (changed fields)`, and refusal fields `definitionHash`, `approvedHash`, `changedFields`. Every blocked call writes a `trusted_description` / `call_blocked` row to config audit (before approved hash, after hash/reason/mode/changed fields/findings). Unchanged tools pass with reason `trusted` and no prompt. Limits and tool count are unchanged (399 tools, 53 groups). Genuine R581 metadata digests and description-only legacy approvals migrate once only when their stored definition matches; any other mismatch blocks.
- **Approval panel (R589-003)**: `ConfigAuditPanel.tsx` shows each pending tool's short definition hash with full hash in the `title` tooltip, changed-field chips, poisoning scan result (`clean` / `suspicious` with classes), surface-pin result (configured digest short with full digest tooltip; missing/mismatch states), the existing description diff, and an explicit confirmation checkbox required before the Approve button enables for a changed description. The approved list also shows the short hash with full tooltip. `GET /api/tool-description-gate` adds `surfacePin: { configured, ok, digest, toolCount, checkedAt }` from `surface-pin.json`; `POST /api/tool-description-gate/approve` requires `confirm: true` or `confirmHash` matching the pending hash for a changed tool description (400 `confirmation-required` otherwise) and records `changedFields`, `metadataScan`, `confirmed`, `definitionHash` in audit.
- **Six languages (R589-004)**: 13 new `r589.gate.*` keys in `console/scripts/i18n-base.json` and `part-r589-definition-hash.json` for de/es/fr/uk; `i18n-build` reports 9,050 keys (2,813 hand-written, 6,229 extracted; de/es/uk/fr 9,042/9,042; 0 gaps; PL split core 530, 51 view chunks, rest 378). Compact retro-terminal monospace badges and scan block.
- **Tests (R589-005)**: new `console/tests/r589-tool-definition-hash.test.ts` added to the console plan/shard 4 (167 commands) covers server/console hash parity, key-order/whitespace invariance, description/schema/annotation invalidation, unchanged pass, explicit confirmation, real-server rejection reason and `call_blocked` audit row. Existing `r581-gate-metadata.test.ts` updated to the default-on definition gate and `tool-description-gate.test.ts` updated for explicit confirmation.
- **Root site copy**: `LANGUAGE_KEYS` and the six catalogue cards, shell/lazy copy and `src/i18n/structured-data.generated.ts` updated to 9,050 keys.

## Screenshots (real console, production build, phosphor theme, 1440x1150)

- `console/docs/proof/r589-gate-pl.png`: Polish pending `memory_get` shows `Hash definicji: e028bd2ee67d… <- 5b010846e4d0…`, changed fields `description`, `inputSchema`, `Skan poisoning: czysty`, `Surface pin: zgodny fa413e2f3a…`, the diff, the unchecked confirmation checkbox and disabled Approve button; the surface-pin card shows `fa413e2f3a06517a… · 399 narzędzi`.
- `console/docs/proof/r589-gate-en.png`: English panel with `Definition hash: e028bd2ee67d…`, `Changed fields: description inputSchema`, `Poisoning scan: clean`, `Surface pin: ok`, unchecked confirmation checkbox and disabled Approve.
- `console/docs/proof/r589-gate-de.png`: German panel with `Definition-Hash: e028bd2ee67d…`, `Geänderte Felder: description inputSchema`, `Poisoning-Scan: sauber`, `Oberflächen-Pin: konform` and the German confirmation checkbox.

## Gates (run one at a time)

- `cd console && npx tsc --noEmit`: PASS.
- root `npx tsc --noEmit`: PASS.
- `cd console && npm run i18n:gate`: PASS — OK, 141 UI files + server files, 110 allowlisted texts, 4 allowlisted paths.
- `cd console && npm run verify:generated`: PASS — 22/22 artifacts fresh (including `site-screenshots` and `site-build-id` after hero refresh).
- `cd console && npm run security:scan`: PASS — dependency scan written, surface manifest match.
- `node console/scripts/workflow-lint.mjs`: PASS — 2 bounded checkout jobs, retry/backoff contract, workflow-lint job, console-integration job, actions/checkout@v7.
- `cd agent-env-mcp-server && npm run verify:docs`: PASS — every link/anchor/number matches, 399 tools in 53 groups, no unpublished version claimed.
- root `npm run check:facts`: PASS — 399 tools, 53 groups, 20 hosts, 88 suites, 7 profiles, version 0.1.76, all generated facts fresh.
- root `npm run security:audit`: PASS — 0 advisories.
- `cd integrations/skill-catalog && .venv/bin/python -m unittest discover`: PASS — 129 tests OK in 12.3s.
- Console test plan: 167 commands, shards 1–4 PASS (23 + 26 + 23 + 95 commands; 181s, 127s, 126s, 546s). The first shard 4 run caught `server-core.ts` at 5029 lines in `r571-module-boundaries.test.ts`; moved the gate GET route to `console/src/server/routes/r569-routes-8199.ts` and compacted the approve confirmation to 4995 lines, then reran shard 4: 95/95 PASS. Browser-only sections of R553–R557 skipped locally because `console/dist` was temporarily moved aside (no libglib in this VM); their API sections passed and CI runs them with the browser libs.
- `cd console && npm run build`: PASS — wrote `dist` and `dist-server` for 0.1.76.
- `cd console && node scripts/chunk-report.mjs --check-budget`: PASS — per-route JS gzip budgets 53/53, default overview 130877 B of 333587 B.
- root `bun run build`: PASS — site build, screenshots check and image budgets within limit.
- `node scripts/check-screenshots.mjs --check`: PASS — 6 localized screenshots match languages, disk SHA-256 hashes and console UI history (shots from `f2783bc12a4d`, last console UI change `f2783bc1`).

## Commits, CI, deploy and live check

- Functional commit: `f2783bc1` — `feat(R589): gate tools on canonical definition hash and show hash/scans in approval panel`.
- Hero refresh commit: `bcb6d77a` — `fix(R589): refresh console overview hero screenshots` (six 2880x1800 PNGs, new manifest hashes/bytes, build id `de63b95a96df5f23`).
- Rebased over R588 (SEP-2792 localized descriptions) before pushing; combined i18n count is 9,050 keys (R588 9,037 + R589 13), and the hero manifest references the rebased UI commit `f2783bc1`.
- Production deploy: succeeded — operation `a2304fa0-6f61-41a4-bfca-9777c03f5b54`, request id `r589-definition-hash-deploy-20261231-01`, created 2026-12-31T14:35:05Z and completed 2026-12-31T14:35:10Z on `https://mcp-aio.freebuff.site` (replaced the previous production deploy from the parallel R588 chat at the owner's direction).
- Live check: PASS — `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live` reported live build `de63b95a96df5f23` matches `main` (`7fb0fc25`, asset `/assets/index-Cc3dcATs.js`); language pages en/pl/de/es/fr/uk all serve build `de63b95a96df5f23`; HTTP 200 and localized titles verified for all six, 9,050 translation keys in the live page.
- CI: success — GitHub Actions run `52984258866` on `b06715b1` passed 34/34 jobs with 0 failures and 0 cancelled, including Operator console suites 1/4–4/4, Real Chromium, Docker, Node 20/22/24, packed tarball, root site and console container image; earlier R589 runs `52982678504` and `52983726015` were cancelled by parallel pushes on `main`.
