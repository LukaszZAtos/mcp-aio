# Skills over MCP (R83; directory reads R476)

R83 implements gap L1 from the round 11 research
(`docs/research/round11-2026-12.md`): MCP-AIO serves skills over the
[Skills extension](https://modelcontextprotocol.io/extensions/skills/overview)
(SEP-2640, extension id `io.modelcontextprotocol/skills`), so a host can show
the list of procedures and load only the one it needs instead of paying for
all instructions in `tools/list`.

## What is published

| Source | Published | URI |
| --- | --- | --- |
| Repository Agent Skill at `.agents/skills/mcp-aio/SKILL.md` | always, from the repository source | `skill://mcp-aio/mcp-aio/SKILL.md` |
| Repository skill supporting file `.agents/skills/mcp-aio/references/protocol-quick-reference.md` | always, from the repository source | `skill://mcp-aio/mcp-aio/references/protocol-quick-reference.md` |
| Repository playbooks in `agent-env-mcp-server/src/lib/playbooks.ts` (6: `first-run`, `fix-test`, `research-rag`, `deploy`, `triage-pr-issue`, `security-owasp`) | always, from the repository source | `skill://mcp-aio/playbook-<id>/SKILL.md` |
| Local skill store skills with R10 gate status `promoted` | only `promoted` | `skill://mcp-aio/<slug>/SKILL.md` |
| Skills downloaded automatically by R527 skill sync (latest version reason `Auto-downloaded by skill sync from …`) | new or changed catalog entries, unless locally edited; a built-in baseline needs the explicit `AGENT_ENV_SKILL_SYNC_AUTO_DOWNLOAD_BUILTINS=1` opt-in (off by default) | `skill://mcp-aio/<slug>/SKILL.md` |

Never published: `candidate`, `demoted` and `rejected` skills, pending
candidates, raw files from `AGENT_ENV_HOME` outside the skill store folder,
and any skill whose content matches a secret pattern.

The existing `tools/list` does not change:

- `skills/list` and `skills/get` are MCP JSON-RPC methods from SEP-2640, not
  tools. MCP tool names also cannot contain `/` (`TOOL_NAME_PATTERN` is
  `A-Za-z0-9_.-`), so the documented slash names are methods.
- Result: 399 tools in 53 groups, gateway still five tools and 2,533 measured
  schema tokens, minimal still twenty-one tools. No profile gained or lost a tool.
- `USAGE_META_TOOLS` is unchanged because no meta-tool was added.

### Repository skill

The MCP AIO Agent Skill folder is read from `.agents/skills/mcp-aio/` by
`console/agent-env-mcp-server/src/lib/repo-skill.ts` and every regular file is
published verbatim (SKILL.md as `skill://mcp-aio/mcp-aio/SKILL.md`, supporting
files under the same skill root) next to the playbooks. The build copies the
whole skill folder, not only SKILL.md. Its frontmatter
description says who loads it and when: project-skill-folder hosts load it at
startup, and Skills over MCP hosts discover it with `skills/list` and load it
when the model or user selects it for a task that uses MCP AIO. The payload
shape is covered in `skills-extension.test.ts` (result hint fields, `uri`,
`frontmatter` and `resources` with `sha256:` digest and byte size). A matching
`size` and `sha256` digest proves the file is the one listed, not that its
instructions are safe; treat skill content as untrusted input. It is
included in `skills/list`, `skills/get`, `resources/read`, the surface pin and
the poisoning scan; when the file changes, `skills/get` refreshes the digest
and an old read answers `SKILL_DIGEST_MISMATCH`. Hosts that scan project skill
folders read the same file directly on launch; see
[agent-skill.md](agent-skill.md).

### Playbooks

Each playbook becomes one static skill. The generated `SKILL.md` has YAML
frontmatter with `name: playbook-<id>` and a single-line `description` from
`whenToUse`; the body is the full `playbookMarkdown` (goal, ordered steps with
tool names, done, pitfalls, tip, alternatives). Tools named in a playbook are
already checked against the registry by `tests/playbooks.test.ts`.

### Promoted skills

A promoted skill is read through `SkillStore` and the `SkillGateService`
report with `status: 'promoted'`. The served `SKILL.md` has a normalized
frontmatter (`name` = URI slug, 1–64 lowercase letters/digits/hyphens, and
`description` from the store record) plus the stored instructions verbatim.
Extra files from `record.files` are served verbatim with their relative paths
under the skill root. Paths are validated (`..`, absolute paths, backslashes
and symlinks are rejected). SEP-2640 limits are enforced (`SKILL_LIMITS`): at
most 512 resources per skill including `SKILL.md` and at most 16 MiB total
(`16,777,216` bytes), with no 512 KiB per-file cap; a skill that breaks a rule
is skipped as a whole. The skill store walks up to 2048 entries so a 512-file
manifest is never truncated. R527 automatic skill sync downloads new or
changed catalog entries into the skill store and marks the version with
`Auto-downloaded by skill sync from <source>`; those skills are published
while their latest version carries that marker. A local edit changes the
version reason, stops automatic publication and is never overwritten by the
next sync. Skills imported manually from a source still need gate promotion;
any skill whose content matches a secret pattern stays excluded.

R546 enforces the same SEP-2640 limits at import time: `sources/import.ts`,
`sources/repo.ts` and `SkillStore.save` reject a skill over 512 files
(including `SKILL.md`) or 16 MiB total with a message that states the limit and
"Nothing was saved", before any live file or version snapshot is written. A
repository import aimed at one skill raises that error; `all: true` reports it
for that skill and continues with the others. Sync runs record `downloaded`
and `rejected` counts plus bounded `rejectedSkills` reasons; the Sources panel
shows both counters and each omission reason.

R546 also makes the built-in baseline auto-download a conscious opt-in:
`AGENT_ENV_SKILL_SYNC_AUTO_DOWNLOAD_BUILTINS=1` (default off) downloads the
existing entries of built-in sources on the first run. Without it, a built-in
baseline is skipped and only new or changed entries download later, so the
memory baseline stays within its 20% gate. The E2E test verifies that an
opt-in baseline download is published by `skills/list`.

## Secret scan

Every published file is scanned with the same `redactText` patterns as the
audit log (`aenv_`, `sk-`, `AIza`, `ghp_`, `xox`, `AKIA`, bearer tokens, private
keys and generic `token=`/`password=` assignments). A skill with a hit in
`SKILL.md` or any extra file is excluded completely; its name, description and
content do not appear in `skills/list`, `skills/get` or `resources/read`.

Result on the repository skill and playbooks: all generated `SKILL.md`
documents, including `mcp-aio`, are clean (0 secret findings). Promoted skills are scanned on every build; a
promoted skill with a hit is skipped with no partial exposure. There is no
allowlist or redaction inside skill content: exclusion is all-or-nothing.

## Protocol

The same extension id is listed by the R82 Server Card and AI Catalog
(`remotes[0].extensionsInfo`, from `DECLARED_EXTENSIONS`), so discovery
before connection and live `server/discover` agree.

`server/discover` advertises:

```json
{
  "capabilities": {
    "resources": {},
    "extensions": { "io.modelcontextprotocol/skills": { "directoryRead": true } }
  }
}
```

`skills/list` returns `resultType: "complete"`, `skills`, and on the modern
2026-07-28 era `ttlMs: 60000` and `cacheScope: "private"` (the list includes
local promoted skills, so it is not shared between callers). Pagination uses
opaque `nextCursor` / `params.cursor`, 50 skills per page. Each skill entry is
atomic: its `resources` manifest (every file with `sha256:` digest and byte
size computed from the served bytes) is complete and is never split across
pages; a large manifest still fits one entry and `skills/get` returns the same
entry shape directly.

Each entry has the SEP-2640 shape:

```json
{
  "uri": "skill://mcp-aio/deploy-checklist/SKILL.md",
  "frontmatter": { "name": "deploy-checklist", "description": "Checklist before a deploy" },
  "resources": [
    { "uri": "skill://mcp-aio/deploy-checklist/SKILL.md", "digest": "sha256:...", "size": 231 },
    { "uri": "skill://mcp-aio/deploy-checklist/references/guide.md", "digest": "sha256:...", "size": 32 }
  ]
}
```

`skills/get` takes `{ "uri": "<skill URI>" }` and returns the same entry in
`result.skill`. An unknown URI returns JSON-RPC error `-32602` with a message
that names `skills/list` and a `hint` plus the first 20 available URIs.

Skill files are read with the standard `resources/read` method. The server
registers one resource template `skill://{+path}` (entry URIs use the
`skill://mcp-aio/` base). `resources/list` lists every published skill root and
subdirectory as `inode/directory` and every published file with its media type:
`SKILL.md` keeps the frontmatter name and description, and supporting files use
their file name. The namespace root `skill://mcp-aio` is not in
`resources/list`; browse it with `resources/directory/read`. Excluded skills,
secret files and unlisted files never appear.

### Directory reads (R476 / SEP-2640)

The server declares `{"directoryRead": true}` under
`capabilities.extensions["io.modelcontextprotocol/skills"]` and serves the
optional `resources/directory/read` method. It lists direct children only:

- `skill://mcp-aio` lists the published skill directories (not excluded
  candidate, demoted, rejected or secret skills).
- `skill://mcp-aio/<skill>` lists the skill's `SKILL.md`, root files and
  subdirectories (for example `references` for `mcp-aio` and
  `deploy-checklist`).
- A child directory carries `mimeType: "inode/directory"`; a child file uses
  its media type (`text/markdown` for `.md`). Directory URIs have no trailing
  slash.

Results use the same `ttlMs: 60000` and `cacheScope: "private"` cache hints,
50 children per page, an opaque `nextCursor` / `params.cursor` round-trip and
`resultType: "complete"` on the modern era. A file URI, unknown URI, trailing
slash or invalid cursor returns JSON-RPC `-32602` (Invalid params). The directory tree is built only from published skill manifests: excluded skills,
secret files, symlinks and unlisted files never appear, and a live directory
read never changes the retained manifest. R478 makes `resources/list` expose
the same published tree (skill roots, subdirectories and supporting files) so
generic MCP resource clients can discover every skill file without calling the
Skills-specific methods.

### Integrity

Digests are `sha256:<64 lowercase hex>` over the served bytes, with the exact
byte length in `size`. `skills/list` and `skills/get` refresh the cached
manifest. `resources/read` reads the file live and compares its SHA-256 with
the cached manifest: when the file changed, for example because an operator
edited `SKILL.md` on disk, the read is refused with
`SKILL_DIGEST_MISMATCH` and a hint to call `skills/get` for a fresh manifest.
After `skills/get` the new digest is published, so a host sees a changed
digest and asks the user for consent again. The cache lives per skill store in
the process, so it also covers the per-request MCP servers of the HTTP
endpoint.

### Auth and profiles

The methods and `skill://` resources use the same `/mcp` bearer token, scopes,
profile clamping and redaction layer as everything else. No new tool group or
profile flag exists; every profile receives the extension capability, and
`minimal` stays at twenty-one tools with an unchanged `tools/list`.

## What is not exposed

- No hooks, scripts, executable files or code execution. Skill content is
  data for the host model, never a command the server runs.
- No arbitrary filesystem browsing: `resources/directory/read` lists only
  directories derived from published skill manifests.
- No raw `AGENT_ENV_HOME` content: only repository playbooks and files inside
  the validated skill folder of a promoted skill.
- No grading, ranking or usage-learning entries: these are not tools and do
  not touch `tool_search` or the control sets.

## Protocol checks done here

Checked over HTTP with the 2026-07-28 JSON-RPC envelope against the real app
in `tests/skills-extension.test.ts`: `server/discover` capabilities,
`tools/list` counts for gateway/minimal/full, `skills/list` filtering of
candidate/demoted/rejected/secret skills, manifest digests and sizes against
`resources/read` bytes, `skills/get` equality and unknown-URI hint, the
`SKILL_DIGEST_MISMATCH` path after a file change, and `resources/directory/read`
for the namespace root, skill roots, subdirectories, repository supporting
file, 50-child pagination and invalid file/unknown/trailing-slash/cursor
URIs. R545 adds checks for a skill over 512 files, a skill over 16 MiB, a
complete 52-file manifest in one atomic entry, a changed file answering
`SKILL_DIGEST_MISMATCH`, and R527 auto-download publication with local-edit
protection. R527 auto-download skips baseline entries of built-in sources so a
fresh home does not download the whole built-in catalog at boot; newly added or
changed entries of built-in sources and baseline entries of user sources still
download into the skill store. The official conformance 0.2.0 scenario
`sep-2640-skills-directory` passes 7/7 checks against the real server
(`console/docs/proof/r476-skills-directory.md`).

Not run in this environment: Claude Code v2.1.331+ / v2.1.332+ and VS Code
1.147 host flows (host loads the skill and asks for consent). To check on your
side: connect the server as a modern client, confirm `server/discover` lists
`io.modelcontextprotocol/skills`, call `skills/list`, read one URI with
`resources/read`, then edit a promoted skill and confirm the host sees the
digest change and asks for approval again.

## SDK 2.6 migration (R341)

Both packages now declare `@modelcontextprotocol/server` and
`@modelcontextprotocol/client` `^2.6.0`, and both lockfiles resolve 2.6.0.
SDK 2.6.0 makes `SkillsExtension` a server extension: build it with
`createSkillsExtension(...)` in `agent-env-mcp-server/src/lib/skills-extension.ts`
and pass it in `new McpServer(..., { extensions: [... , skills] })` in
`runtime.ts`. The deprecated `SkillsExtension.attach(server)` call is gone;
`tests/skills-extension.test.ts` scans every `src/` tree and fails if `attach(`
appears in a source file. On upgrade, construct the extension before
`new McpServer`, add it to `extensions` (last, after the custom Tasks/Events
extensions), remove any post-construction `attach` call, and keep
`registerResources(...)` after the server constructor. A second skills
extension on one server fails construction with a duplicate extension id.
The published skills, descriptions, size limits, frontmatter validation,
digests, `resources/read` behavior and cache hint (`ttlMs: 60000`,
`cacheScope: "private"`) are unchanged; the registered template stays
`skill://{+path}` (passing `baseUri` to the constructor would change
`resources/templates/list`, so we do not pass it). Our custom Tasks/Events
extensions stay; SDK `ext/events` and `ext/tasks` are experimental and have a
different contract.

SDK 2.6.0 also adds `events/poll`, `events/stream`, `events/subscribe` and
`events/unsubscribe` to the `Mcp-Name` standard request-header table:
`createMcpHandler` answers `400 -32020` when the header is missing or does not
match `params.name`, and the 2.6 client sends it. Clients older than 2.6 must
send `Mcp-Name` for these methods (or upgrade) when they use our custom Events
extension. `Mcp-Param-Tool` validation did not change. See
[transport-conformance.md](transport-conformance.md) and
`docs/proof/r341-skills-sdk26.md`.

## Tests

`console/tests/skills-extension.test.ts` covers the secret scan of all
playbooks, manifest-to-file SHA-256 and size agreement, exclusion of
`candidate`/`demoted`/`rejected` and secret-bearing skills, the unknown-skill
error with a hint, `resources/read`, `skills/get`, changed-file rejection,
extension advertisement and unchanged tool counts.
