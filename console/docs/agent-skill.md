# Agent skill

MCP AIO ships one standard Agent Skill so an AI agent knows how to use the
product the moment it starts, with no manual configuration.

## Where it lives

- Canonical file: `.agents/skills/mcp-aio/SKILL.md`.
- Claude Code mirror: `.claude/skills/mcp-aio/SKILL.md` (identical bytes;
  `tests/agent-skill.test.ts` fails if the copies drift).
- Skill name: `mcp-aio`; frontmatter has `name` and a single-line
  `description`, and the body stays under 500 lines.

The skill teaches the full loop: zero-config connection (OAuth on
`https://mcp.zielu.uk/mcp?profile=gateway`, token fallback in `AENV_TOKEN`,
local stdio, `setup --host <id> --apply`), the 7 profiles and the 52 tool
groups, `tool_search` -> `tool_describe` -> `tool_dispatch` (and
`code_mode_exec`), result reading with `_untrustedContent`, retry safety and
`Idempotency-Key`, memory, skills and handovers across sessions, the repository
playbooks, where the docs live and common mistakes.

## How an agent picks it up on launch

| Path | How it is loaded |
| --- | --- |
| Project skill folders | Hosts that scan the repository load `.agents/skills/mcp-aio/SKILL.md` on launch (Codex, Cursor, GitHub Copilot, VS Code, Gemini CLI, OpenCode). Claude Code loads `.claude/skills/mcp-aio/SKILL.md`; Cursor also reads `.claude/skills` for compatibility. |
| Skills over MCP | The server publishes the same bytes as `skill://mcp-aio/mcp-aio/SKILL.md`. Hosts with the Skills extension (`io.modelcontextprotocol/skills`, SEP-2640) call `skills/list` on connect and read the file with `resources/read`; no file copy is needed. |
| Server build and image | `console/scripts/build-server.mts` copies the canonical file to `dist-server/skills/mcp-aio/SKILL.md`; the console Docker image ships it and the source `repo-skill.ts` resolver also reads the repository path in local runs. |
| Host setup CLI | `node agent-env-mcp-server/dist/index.js setup --host <id> --apply` writes the OAuth URL and the default `gateway` profile. A host that supports project skills or Skills over MCP then gets the skill automatically; no separate copy step exists. |

The server code that publishes the skill is
`console/agent-env-mcp-server/src/lib/repo-skill.ts` together with
`buildPublishedSkills` in
`console/agent-env-mcp-server/src/lib/skills-extension.ts`. The same text is
included in the surface pin and the poisoning scan
(`repoStaticSkillTexts` in
`console/agent-env-mcp-server/src/lib/surface-scan.ts`), so doctor, `surface:pin`
and the security scan cover it like the repository playbooks.

The published source list in [skills-over-mcp.md](skills-over-mcp.md) now
contains the repository MCP AIO skill, the repository playbooks and promoted
skills only. Candidates, demoted, rejected and secret-bearing skills stay
unpublished.

## Tests and proof

- `console/tests/agent-skill.test.ts` checks the two files exist and match,
  the frontmatter rules, the line limit, no secret-like text, every tool and
  group identifier against `TOOL_GROUPS`, every profile id and count against
  `MCP_CLIENT_PROFILES`, every playbook id, every documented path, URL,
  endpoint, shell command, npm script and host id, and that the server serves
  the exact bytes with the expected SHA-256 digest.
- `console/tests/playbooks.test.ts` runs the agent skill check as part of the
  existing start-guidance suite, so `npm test` covers it without adding a new
  suite.
- `npx tsx tests/agent-skill.test.ts` runs the same check alone from
  `console/`.
- Proof: [proof/agent-skill.md](proof/agent-skill.md).
- Automated clean-install proof: `console/scripts/clean-machine.mjs` (run by the existing `Host install matrix` CI job) installs the local tarball in a fresh `HOME` with no `AGENT_ENV_*` variables, starts the server, and checks that `skills/list` lists `mcp-aio`, `skills/get` returns its manifest with the repository SHA-256, and `resources/read` returns the exact repository file; the same job checks the tarball and Docker image contain `dist-server/skills/mcp-aio/SKILL.md`. Still needs a real host: a real agent host loading the skill on launch through its project skill folder or the Skills over MCP extension, because no host binary runs here or in CI. Proof: [proof/r6-skill-clean-install.md](proof/r6-skill-clean-install.md).

When the skill text changes, update both copies and run `npm run surface:pin`
from `console/` so the published skill digest matches.
