# R425 / T153 proof — Skills over MCP host availability

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`. Base at start:
`0acfa7d8`. No version bump, publish, tag or force push. 88 suites, 397 tools
in 53 groups, 20 hosts, host ids, setup defaults and served skill bytes stay
unchanged.

## 1. Sources read on 2026-12-21

- Skills extension:
  [Skills overview](https://modelcontextprotocol.io/extensions/skills/overview)
  and [SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension)
  (Final). Servers declare `resources` plus `io.modelcontextprotocol/skills` in
  `server/discover`; they implement `skills/list` and `skills/get`; skill
  files are read with `resources/read`; `resources/directory/read`
  (`directoryRead`) is optional and MCP-AIO does not use it.
- Claude Code: [2.1.353 release](https://github.com/anthropics/claude-code/releases/tag/v2.1.353)
  (2026-12-18), [Skills from MCP servers are generally available](https://claude.com/changelog/skills-from-mcp-servers-are-generally-available)
  (2026-12-18) and [Claude Code skills docs](https://code.claude.com/docs/en/skills).
  Skills from MCP servers are GA in 2.1.353, on by default for Pro, Max and
  Ultra (Team/Enterprise off until 2027-01-21 unless an admin changes two
  settings); the docs give 2.1.331 minimum and 2.1.347+ for claude.ai
  connectors. Project skills load from `.claude/skills/<name>/SKILL.md`.
- OpenCode: [skills docs](https://opencode.ai/docs/skills/) and
  [2.6.0 changelog](https://opencode.ai/changelog/v2.6.0) (2026-12-17).
  Connected MCP servers expose skills as `<server>:<skill>` by default; nothing
  is read until a skill or file is used and every file is checked against the
  listed size and digest. Project folders: `.opencode/skills/`,
  `.agents/skills/`, `.claude/skills/`.
- Codex: [skills docs](https://developers.openai.com/codex/skills) and 0.179.0
  (2026-12-17). Codex loads project skills from `.agents/skills/` from the
  working directory up to the repository root (and user/admin/system
  locations). It does not call `skills/list` or read skill files with
  `resources/read`; skills travel as local folders or plugins. Skills over MCP
  stays `no`.
- Other dated reads on 2026-12-21: [VS Code Agent Skills](https://code.visualstudio.com/docs/copilot/customization/agent-skills)
  (Skills from MCP servers is experimental and off by default,
  `chat.agentHost.mcpSkills.enabled`, Copilot harness only, so `partial`),
  [Kiro skills](https://kiro.dev/docs/skills) (`.kiro/skills/`, `.agents/skills/`
  in CLI 3.7.1+, MCP skills since CLI 3.7.0 with approval),
  [Goose skills](https://block.github.io/goose/docs/guides/context-engineering/using-skills/)
  (`.agents/skills/`, `.goose/skills/`, `.claude/skills/`), Cursor skills docs
  (`.agents/skills/`, `.cursor/skills/`, `.claude/skills/` compatibility; no
  Skills over MCP), and the host-matrix dated source table for the remaining
  hosts.

## 2. Per-host answers (recorded 2026-12-21)

Full table: `console/docs/host-capabilities.md` section
"Skills availability (R425 / T153, read 2026-12-21)". Each row has project
skill folders, Skills over MCP (`skills/list`, `resources/read`), limits and a
dated source. Same values in every host page line
`- Skills availability (read 2026-12-21): ...` and the matrix `skills` column.

| Host id | Project skill folders | Skills over MCP | Note |
| --- | --- | --- | --- |
| `claude-code` | yes | yes | GA in 2.1.353 (2026-12-18); `.claude/skills/` project folder |
| `codex` | yes | no | `.agents/skills/` local; no `skills/list` (0.179.0) |
| `cursor` | yes | no | `.agents/skills/`, `.cursor/skills/`, `.claude/skills/` compatibility |
| `vscode` | yes | partial | MCP skills experimental, off by default (`chat.agentHost.mcpSkills.enabled`) |
| `inspector` | undocumented | yes | modern/auto era; `skills/list`, `skills/get`, digest/frontmatter |
| `kiro` | yes | yes | `.kiro/skills/`, `.agents/skills/`; MCP skills since CLI 3.7.0 |
| `claude-desktop` | undocumented | partial | Desktop connectors do not deliver Skills over MCP |
| `goose` | yes | no | `.agents/skills/` project; v1.64.0 has no Skills over MCP |
| `hermes` | undocumented | no | no dated source; matrix marks Skills not supported |
| `windsurf` | undocumented | no | no dated source; matrix marks Skills not supported |
| `gemini-cli` | yes | no | local Agent Skills only; no `skills/list` in 0.74.1 |
| `copilot-cli` | yes | partial | `.copilot/skills/` in 1.0.129+; MCP skills `--experimental`, consent |
| `zed` | undocumented | no | no dated source; no skills extension |
| `continue` | undocumented | no | read-only since 2026-12-14; no dated source |
| `openclaw` | undocumented | no | no dated source; matrix marks Skills not supported |
| `opencode` | yes | yes | 2.6.0 server skills by default; `.opencode/skills/` etc. |
| `antigravity` | undocumented | no | no dated source; matrix marks Skills not supported |
| `grok-build` | undocumented | no | `x.ai/skills/list` protocol, not SEP-2640 |
| `postman` | undocumented | partial | declares skills extension, calls `skills/list` and `skills/get` |
| `microsoft-365-copilot` | undocumented | no | no dated source; matrix marks Skills not supported |

Hosts with neither a project skill folder path nor Skills over MCP: none claim
support; the `undocumented` / `no` rows mean the repository skill needs a
copied folder, plugin or another host.

## 3. Changes

- `console/docs/host-capabilities.md`: adds the dated Skills availability
  section and table before the per-host detail table (the existing 10-column
  detail table stays unchanged; `features-data.mjs` and the host smoke still
  read 20 detail rows).
- `console/docs/host-matrix.md`: new "Skills availability" section; VS Code row
  Skills `yes` -> `partial` with dated reason; dated source status updated.
- `console/agent-env-mcp-server/src/lib/host-matrix.ts` and its byte-identical
  mirror `agent-env-mcp-server/src/lib/host-matrix.ts`: VS Code `skills:
  'partial'`, protocol note and doctor advice record the experimental opt-in.
- All 20 `console/docs/hosts/<host>.md`: one dated
  `- Skills availability (read 2026-12-21): ...` line with the same values,
  limits and dated source.
- `console/docs/agent-skill.md`: new "Host availability (read 2026-12-21)"
  section with extension state, Claude Code GA, OpenCode 2.6.0, Codex 0.179.0
  and the link to the per-host table.
- `console/tests/host-smoke.test.ts`: R425 offline checks and negative cases.
- `console/docs/continuous-improvement-tasks.json`: T153 landed, round 38
  landed 2, notes updated. `console/CHANGELOG.md`: R425/T153 entry under the
  current version heading.
- Rebase note: pulled `origin/main` before commit and push (through
  `713229f3` for `23765aa2`, then `67f6bb23` for the `51e98615` follow-up);
  resolved CHANGELOG and queue-note conflicts by keeping all round-38
  deliveries (T150-T154, round 38 landed 5), and kept upstream's R424 wording
  fix in `console/docs/proof/site-agent-skill.md`.

## 4. What the offline check pins

In `console/tests/host-smoke.test.ts` (suite count stays 88):

- The `## Skills availability (R425 / T153, read 2026-12-21)` section exists in
  `docs/host-capabilities.md` and has exactly 20 rows, one per `SETUP_HOSTS`
  host, 5 columns each, values only `yes`, `partial`, `no`, `undocumented`.
- Every row has a dated source; every host that claims `yes` or `partial` for
  project skill folders or Skills over MCP must carry the dated source read
  2026-12-21. A synthetic row with its dates removed fails with
  "claims skill support without a dated source"; a row with no date fails with
  "skills row needs a dated source".
- Each host page has the dated skills line; its two values must equal the
  `host-capabilities.md` table, and the Skills over MCP value must equal
  `HOST_MATRIX[host].skills` (the matrix vs host page check). Mutating a host
  page value and mutating the matrix value each fail with the disagreement
  message.
- `docs/agent-skill.md` has the dated Host availability section with the Claude
  Code 2.1.353 GA, OpenCode 2.6.0, Codex 0.179.0 and VS Code 1.151.1 notes;
  `host-capabilities.md` cites SEP-2640, project skill folders and Skills over
  MCP.
- Host count stays 20 and `SETUP_HOSTS` stays 20.

## 5. Gates and CI

- `cd console && npm test`: exit 0 (88 suites; host smoke PASS, R425 checks and
  negative cases pass).
- `cd console && npm run lint`: exit 0.
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0 (all links, anchors
  and registry counts match).
- `MCP_AIO_DIR=. npm run check:facts`: exit 0 (0.1.75, 397 tools in 53 groups,
  20 hosts, 88 test suites, 7 client profiles).
- `cd console && npm run security:scan`: exit 0, `high=0 medium=113 files=391
  packages=394 poisoningTools=382 poisoningSkills=7 poisoningBridge=0
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match` (final tree after the rebase).
- `cd console && npm run verify:generated`: exit 0, 13/13 artifacts fresh.
- `cd agent-env-mcp-server && npm run build && node --test
  scripts/doctor-config.test.mjs`: exit 0, 17 pass / 0 fail after updating the
  R197 VS Code `skills` expectation to `partial` in `51e98615`.

## 6. CI

Push `23765aa2` started [ci.yml run
50837751101](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50837751101).
That run failed on Node 20, Node 22, Node 24 and `Operator console`: the Node
jobs failed `doctor-config.test.mjs:1289` because the R197 test still expected
VS Code `skills: yes` (fixed in `51e98615`), and `Operator console` failed the
separate `Memory recall gate` step with `rag recall@1 actual=0.525 limit>=0.65
FAIL`.

Push `51e98615` started [ci.yml run
50841547762](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50841547762),
**22/23 jobs succeeded**. Node 20, Node 22 and Node 24 now pass. The only
failed job is `Operator console` (job `156914770656`), step `Memory recall
gate`: `rag recall@1=0.525` (limit `>=0.65`) FAIL, while recall@5 0.875,
median 24.836 ms, p95 28.358 ms and `corpus_files=508` passed/same. This is
the pre-existing upstream R408 retrieval regression (`b2495f4a`, recorded in
`r423-retry-safety.md` and `r417b-p95-steady.md`), not caused by this task:
R425 changes only docs, host-matrix metadata and tests, not RAG ranking,
frozen questions or thresholds. A manual `workflow_dispatch` was issued
while the push run was not yet visible; run `50841547762` is the push run
for `51e98615`. `Site version` failure is the known missing deploy credential.
No publish, tag, force push, conformance workflow job, deploy workflow, site
or console UI change was made. D15 remains open for the owner.
