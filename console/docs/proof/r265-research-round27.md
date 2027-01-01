# R265 — research round 27 and next-stage plan

Date: 2026-12-19. Starting base: `main` at `6445fed2` (`git pull --rebase origin main` reported already up to date). Version stays 0.1.72 (console) and 0.2.0 (standalone package); 400 tools in 53 groups, 88 test suites, 7 client profiles, 20 hosts, 8 themes, 6 languages. No application code, tool, view, version, gate threshold, ranking, frozen set, limit, dependency or CHANGELOG entry changed. R264 (local conformance fixture adapter) was in flight and not on `origin/main`; its files and the untracked `console/p3/` directory were not touched.

## What changed

- `console/docs/research/round27-2026-12.md` — new research report (brief in Polish; report in English like rounds 24–26):
  1. What the repo has now at `6445fed2`, with file evidence: T50 auth parity (119 rows), T51 MCP Apps relay/CSP, T52/R263 official conformance audit (suite 0.2.0, 25 pass / 59 fail / 52 skip), T53 watchlist (CIMD row updated by R260, SEP-3405 claim fixed by R261), T54 per-row host dates, T55 prompt-cache test and USD table, T56 cost-per-correct fields (`--fake` 17/17, $0.0050112), T57 incident playbook, R260 CIMD draft-03, R261 bug hunt, R262 site refresh; R264 not on main.
  2. Market and spec state checked 2026-12-19: MCP 2026-07-28 current, 2027-03-30 next, CM review with soft freeze 2027-01-15, no SEP merged by 2026-12-18, SEP-3498 and SEP-3543 polls passed 2026-12-11; DPoP (SEP-1932) and WIF (SEP-1933) experimental; conformance 0.2.0 (65 server / 48 client / 3 auth scenarios, `--requirements`, `--expected-failures`, `--suite all`, Tasks/Skills/DPoP/WIF scenarios, open PRs #632/#635/#640/#556, Honcho baseline use); Claude Code 2.1.353 (skills GA), Codex 0.179.0, Devin identity headers, Claude platform MCP tool images/P-384/auto-mode date, TS SDK 2.6.0 `SkillsExtension`/Tasks/events, Python SDK skills PR, ext-skills #186, mcpclients.dev counts, OpenID interop CIMD 14/17 gateways vs OAuth 16 and EMA 11; registry ~96,800–97,993 records; Obot v0.30.0, mcp-memory-service 13.5.0, agentmemory 0.9.38, FastMCP 4.2.10, SkillHub 0.2.32, ContextForge/Bifrost; cost evidence (arXiv 2612.25352 cache writes 9.3% tokens / 54–68% input spend, a2sys, Parasail, SkillZip, Last9); security incidents (Prism Coder CVE-2026-97392, Sylius Host SSRF and `javascript:` redirect URI XSS, IoTDB, filesystem, Qoder, reference servers 35 advisories, Zotero); file uploads and payments status.
  3. Gaps G22–G29 with priorities, evidence and decisions.
  4. Tasks T60–T67 that need no decision (host matrix refresh; DPoP/WIF/EMA evidence; extension/draft conformance sweep; redirect URI injection audit; request-header trust matrix; cache-aware cost addendum; expected-failures baseline after R264; SDK 2.6.0 readiness without upgrade), each with files, tests/checks, acceptance and risk; carried decision tasks unchanged.
  5. New decisions D19 (WIF support: recommend track only), D20 (DPoP default: recommend keep opt-in), D21 (SDK 2.6.0 upgrade: recommend stay pinned and run T67 readiness check).
  6. KPI baselines, out of scope and sourced links with access date.
- `console/docs/proof/r265-research-round27.md` — this proof.

No CHANGELOG entry (per the R265 brief), no version bump, no `npm publish`, no tags, no product code, no dependency change.

## Checks

- `git fetch origin` and `git pull --rebase origin main` — already up to date at `6445fed2` (R261); `git log --oneline` shows R251–R263 commits, no R264 commit; `git status --short` shows only untracked `console/p3/`, untouched.
- Live checks on 2026-12-19: `https://your-server.example/api/health` → HTTP 200 with `{"ok":true,...,"version":"0.1.72"}`; `https://mcp-aio.freebuff.site/` → HTTP 200; `https://your-server.example/server-card` → HTTP 200; `https://your-server.example/.well-known/ai-catalog.json` → HTTP 200; `npm view agent-env-mcp-server version` → 404.
- Repo evidence read: `console/docs/research/round26-2026-12.md`, `console/docs/proof/r250-research-round26.md`, `console/docs/proof/r263-conformance-refresh.md`, `console/docs/proof/r259-t56-cost-per-answer.md`, `console/docs/proof/r258-t55-prompt-cache.md`, `console/docs/proof/r262-site-refresh.md`, `console/docs/spec-2027-03-30.md`, `console/docs/mcp-conformance.md`, `console/docs/transport-conformance.md`, `console/docs/oauth-conformance.md`, `console/docs/host-matrix.md`, `console/docs/tool-search-quality.md`, `console/docs/skills-over-mcp.md`, `console/agent-env-mcp-server/src/lib/skills-extension.ts`, `console/package.json`, `.github/workflows/ci.yml`, `console/scripts/task-cost-eval.mts`; searches for skills, compression, redaction, cache/cost fields, conformance helper and SDK dependencies.
- Web sources checked 2026-12-19 and listed in the report; access date is 2026-12-19 for every URL.
- Docs gate after adding this report and proof: `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (links, anchors and numeric claims pass).
- Facts after adding the files: `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0 (`facts match: 0.1.72 with 400 tools in 53 groups, 88 test suites, 7 client profiles`).
- No full test suite was run for R265: only two new documentation files were added; no code, test, site, workflow or package file changed.

## Files

- Added: `console/docs/research/round27-2026-12.md`.
- Added (gitignored, staged with `git add -f`): `console/docs/proof/r265-research-round27.md`.
- Not changed: code, tests, site, package files, `CHANGELOG.md`, workflows, host matrix, frozen sets, thresholds, rankings, R264 files.

## CI after push

The report and this proof are committed together and pushed to `main` with rebase. A CI run starts on the new commit; the documentation-only change does not alter any runtime, test or site result. The CI state recorded in the report is the observed state of R261/R262 before this commit.
