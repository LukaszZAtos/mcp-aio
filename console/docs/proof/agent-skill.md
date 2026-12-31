# Agent skill proof

Date: 2026-12-21. Branch: `main`. Version stays `0.1.75` (no version bump, no
publish, no tag).

## What was added

- `.agents/skills/mcp-aio/SKILL.md`: canonical Agent Skill (`name: mcp-aio`,
  single-line `description`, 204 lines, under 500). Teaches zero-config
  connection (OAuth on `https://your-server.example/mcp?profile=gateway`, token
  fallback in `AENV_TOKEN`, local stdio, host setup CLI), profiles and tool
  groups, `tool_search` / `tool_describe` / `tool_dispatch` / `code_mode_exec`,
  result reading with `_untrustedContent`, retry safety and `Idempotency-Key`,
  memory / skills / handovers, playbooks, docs paths and common mistakes.
- `.claude/skills/mcp-aio/SKILL.md`: byte-identical mirror for Claude Code.
- `console/agent-env-mcp-server/src/lib/repo-skill.ts`: resolves and reads the
  canonical file from the build output, source tree, or working directory.
- `console/agent-env-mcp-server/src/lib/skills-extension.ts`: publishes the
  same bytes as `skill://mcp-aio/mcp-aio/SKILL.md` through Skills over MCP
  (`skills/list`, `skills/get`, `resources/read`), with live digest checks and
  the existing secret scan.
- `console/agent-env-mcp-server/src/lib/surface-scan.ts`,
  `console/scripts/lib/surface-corpus.mts`, `doctor.ts`: include the skill in
  the surface pin and poisoning scan.
- `console/scripts/build-server.mts` and `console/Dockerfile`: copy the skill
  to `dist-server/skills/mcp-aio/SKILL.md` and include it in the image build.
- `.github/workflows/ci.yml`: add `.agents/**` and `.claude/**` to the push and
  pull-request path filters so skill-only changes run CI.
- `console/tests/agent-skill.test.ts` (invoked by
  `console/tests/playbooks.test.ts`): structural, factual and served-bytes
  checks.
- `console/tests/skills-extension.test.ts`: expected `skills/list` now includes
  `mcp-aio`; checks served bytes and SHA-256 digest.
- Docs: new `console/docs/agent-skill.md`; short pointers in `README.md`,
  `console/README.md`, `console/docs/hosts/README.md`;
  `console/docs/skills-over-mcp.md` updated for the new published source and
  the actual playbook ids; `console/docs/agent-ux.md` R83 note updated;
  `console/CHANGELOG.md` entry under `## 0.1.75 - 2026-12-20`.
- Generated updates: `console/surface-pin.json` (`skillCount: 7`,
  `skillsDigest: a3cb3dee621cc4b2e57ea5cb15204cc4d87cf9ef9bfe9819b21954cb318e7355`),
  `console/docs/proof-security/dependency-scan.md`, and
  `src/release-history.generated.json` (regenerated from the CHANGELOG entry).

## Checks run

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `cd console && npx tsc --noEmit` | exit 0 |
| Agent skill standalone | `cd console && npx tsx tests/agent-skill.test.ts` | PASS: 204 lines, 399 tools, 53 groups, 7 profiles, 21 paths, 5 commands |
| Playbooks suite (runs agent skill test) | `cd console && npx tsx tests/playbooks.test.ts` | PASS (final skill edit) |
| Skills extension | `cd console && npx tsx tests/skills-extension.test.ts` | PASS |
| Console build | `cd console && npm run build` | exit 0; `dist-server/skills/mcp-aio/SKILL.md` written and byte-identical to `.agents/skills/mcp-aio/SKILL.md` (sha256 `1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7`) |
| Full console tests | `cd console && npm test` | PASS, exit 0 on the final tree after rebasing upstream (`ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` in the log) |
| Surface pin | `cd console && npm run surface:pin` | tools=382, skills=7, blocking=0, warnings=0 |
| Security scan | `cd console && npm run security:scan` | high=0, medium=113, files=386, packages=394, poisoningBlocking=0, surfacePin=match, surfaceManifest=match |
| i18n check | `cd console && npx tsx scripts/i18n-build.mts --check` | 7888 keys, 0 gaps in all 5 translations; no UI text added |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | PASS (after proof file added) |
| Site facts | `MCP_AIO_DIR=$PWD node scripts/check-facts.mjs` | PASS: 0.1.75, 399 tools, 53 groups, 7 profiles, 88 suites |
| Generated artifacts | `cd console && npm run verify:generated` | PASS: 12/12 artifacts fresh |
| Hardcoded i18n gate | `cd console && npm run i18n:gate` | OK (115 UI files + server files) |

### What the agent skill test checks

- Both skill copies exist, are identical, stay under 500 lines and contain no
  secret-like text (`containsSecret` from the production redactor).
- Valid frontmatter: only standard keys, `name: mcp-aio` matching the folder,
  single-line description <= 1024 chars.
- Every lowercase snake_case identifier is a registered tool in `TOOL_GROUPS`,
  a registered group, or one of 5 documented protocol/retry labels
  (`safe_read_only`, `safe_idempotent`, `never_retry`, `input_required`,
  `next_step`). No invented tool names.
- All 7 profile ids appear in the table with the exact tool counts computed from
  `MCP_CLIENT_PROFILES` and `TOOL_GROUPS` (gateway 5, minimal 21, coding 40,
  orchestrator 57, research 180, ops 227, full 382), and all 6 playbook ids
  appear.
- Every cited repository path exists (build outputs map to real source
  entrypoints), every resource URI is a real stable resource / playbook / skill
  URI, every endpoint and URL is documented in the repo, and every shell
  command uses existing directories, npm scripts, build outputs, host ids and
  profile ids.
- `buildPublishedSkills` and `createSkillsSource` return
  `skill://mcp-aio/mcp-aio/SKILL.md` with size and SHA-256 matching the
  repository file; only `SKILL.md` is exposed for the repo skill.

## Secret scan

Scanned production source (`console/agent-env-mcp-server/src`,
`console/server.ts`, `agent-env-mcp-server/src`, `console/src`,
`console/scripts`, `scripts`) with patterns for `sk-`, `ghp_`, `AIza`, `AKIA`,
`xox*` and `aenv_` tokens: no hits. Scanned the changed skill/test/doc files:
no hits. Test fixtures with fake tokens were not changed. `npm run
security:scan` reports 0 high findings.

## Not done / limits

- No real host launch was performed (Codex, Cursor, Claude Code, VS Code
  binaries are not installed in this container). Pickup relies on the hosts'
  documented project skill folders (`.agents/skills`, `.claude/skills`) and the
  tested `skills/list` / `resources/read` server path.
- No locale files changed, so no translation update was needed; `i18n-build
  --check` passed unchanged.
- No version bump, no `npm publish`, no tag, no force push.

## CI

Feature commit `8e06655a` was pushed to `main` on 2026-12-21 at 13:36:45Z.

- `CI` workflow run [50812741456](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50812741456)
  completed with **success**: 23/23 jobs, including Node 20, Node 22, Node 24,
  Documentation claims, Dependency and surface scan, Host install matrix, Real
  Chromium, Real Docker, Console container image, Official client
  interoperability, Root site and Site release sync.
- Other push workflows on the same commit succeeded: `Distribution`
  (50812741411), `Server startup and memory gate` (50812741490), `Site images`
  (50812741460) and `Lighthouse` (50812741404).
- `Site version` run 50812741393 failed for a pre-existing reason unrelated to
  this change: `scripts/deploy-site.mjs` is blocked because GitHub Actions has
  no Freebuff Sites credential (`GITHUB_TOKEN` cannot authenticate to Freebuff
  Sites), so production is not deployed on push and the live build id
  `4f50142e76a38194` does not match the `main` build `fecd458d618d8a53`. The
  same workflow failed on the preceding `main` pushes (`4419c9c6`,
  `b1ef428f`, `987be4e7`, `72d988c8`).

This proof update is a proof-only commit with `[skip ci]`.
