# R478 — Full published skill tree in standard MCP `resources/list`

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`, console version
`0.1.75`. No tool, group, profile, version, threshold or budget changed: the
surface stays 397 tools in 53 groups, 88 test suites, 20 hosts and 7 profiles.

## 1. Research pass (read 2026-12-23)

| Source | What it says | Decision |
| --- | --- | --- |
| [SEP-2640 Skills Extension, Final](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/seps/2640-skills-extension.mdx) (Resource Mapping and Directory Listing) | Each file within a skill directory is exposed as an MCP resource under `skill://<skill-path>/<file-path>`. `skills/list` is the authoritative manifest; `resources/list` may be partial; directory resources are addressable whether listed or not; `resources/directory/read` lists direct children with `inode/directory` for subdirectories. | The repository already served every manifest file via `resources/read` and every directory via `resources/directory/read` (R476), but standard `resources/list` exposed only `SKILL.md` entries. Filling that discovery gap is safe and needs no new method or tool. |
| Installed `@modelcontextprotocol/server` 2.6.0 `SkillSource.listResources` and `SkillsExtension.#listResources` | The SDK calls `listResources(ctx)`, keeps resources whose canonical URI starts with the skills base root (`skill://mcp-aio/`), drops others with a warning, and exposes `listResources` in standard `resources/list`. | Build the list from published manifests only. Skill roots, subdirectories and files under `skill://mcp-aio/<skill>/...` are valid; the namespace root `skill://mcp-aio` stays out of `resources/list` and remains served by `resources/directory/read`. |
| [MCP draft changelog](https://modelcontextprotocol.io/specification/draft/changelog) and [MCP roadmap](https://modelcontextprotocol.io/development/roadmap) | Draft since 2026-07-28 still has only the CIMD draft-03 reference update and optional `_meta` restoration; next release target is 2027-03-30 with soft freeze 2027-01-15. | No new stable core requirement to implement now. |
| [ext-apps v2.2.0](https://github.com/modelcontextprotocol/ext-apps/releases/tag/v2.2.0) and `@modelcontextprotocol/conformance` 0.2.0 | Both remain the latest releases read on 2026-12-23. | No dependency or conformance baseline change. |

## 2. What changed

- `console/agent-env-mcp-server/src/lib/skills-extension.ts`:
  `SkillSource.listResources` now derives a deduplicated, URI-sorted list from
  the published catalog instead of returning only `SKILL.md` entries:
  - each published skill root and every subdirectory referenced by its manifest
    is listed with `mimeType: "inode/directory"` and no trailing slash;
  - every published file is listed with its media type (`text/markdown`,
    `application/json`, `application/yaml`, `text/plain`, or
    `application/octet-stream`), with the file name as the resource name;
  - each `SKILL.md` keeps the frontmatter `name`, `title` and `description`;
  - excluded candidate/demoted/rejected/secret skills, secret files, symlinks
    and unlisted files never enter the list because it is built only from
    published manifest entries.
- `console/docs/skills-over-mcp.md`: documents the standard resource list and
  the namespace-root boundary.
- `console/tests/skills-extension.test.ts` (existing suite, 88 suites stay 88):
  checks skill-root and subdirectory resources, supporting files and their
  media types, repository supporting file
  (`skill://mcp-aio/mcp-aio/references/protocol-quick-reference.md`),
  `SKILL.md` frontmatter metadata, directory URI trailing-slash rules and that
  excluded skill content never appears under `skill://`.
- `console/CHANGELOG.md`: R478 entry under Unreleased.
- `public/images/hero/console-overview-{en,pl,de,es,fr,uk}.png`,
  `src/hero.generated.json` and `src/build-id.ts`: the six localized hero
  captures were refreshed with `scripts/capture-hero.mjs` from commit
  `2bb208aa` (R477 changed `console/src/views/McpAppsPreviewView.tsx`, so the
  screenshot gate required new captures), after upstream added the site memory
  and search section (`108b5454`); the site build id was then rewritten to
  `36cddde8baa345de`. The capture ran with the headless browser from the
  local Playwright cache plus the system library and font directories already
  present under `/tmp/pwlibs` (`LD_LIBRARY_PATH`, `FONTCONFIG_FILE`) because the
  sandbox image lacks `libglib` and fontconfig by default; no tracked file was
  changed for that setup.

No tool descriptions, schemas, annotations, profiles, tool counts, dependency
versions or `console/surface-pin.json` changed.

## 3. Verification performed

Local targeted checks:

- `cd console && npx tsx tests/skills-extension.test.ts` ->
  `skills-extension.test.ts: ok` (includes the new R478 `resources/list`
  assertions: roots, subdirectories, supporting files, metadata, exclusion and
  no trailing slash on directory URIs).
- `cd console && npx tsx tests/mcp-apps.test.ts` -> `ALL MCP APPS TESTS PASSED`
  (the standard `resources/list` now also carries the skill tree and still
  contains every MCP Apps resource).

Repository gates:

- `cd console && npm run lint` (`tsc --noEmit`) -> exit 0.
- `cd console && npm run security:scan` -> `high=0 medium=116 files=417
  packages=391 poisoningTools=392 poisoningSkills=7 poisoningBridge=0
  poisoningFindings=3 poisoningExempted=3 poisoningBlocking=0
  poisoningWarnings=0 surfacePin=match surfaceManifest=match` (report updated).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> `facts match: 0.1.75 with
  397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles`.
- `cd console && npm run verify:generated` -> `PASS verify:generated: 21/21
  artifacts fresh` after the rebase onto `108b5454`, the hero capture and the
  build-id rewrite.
- `node scripts/check-screenshots.mjs --check` -> `PASS`, six localized
  screenshots from `2bb208aa`.
- `cd console && npx tsx tests/site-gallery-data.test.ts` -> passed
  (six localized hero captures, 396 WebP files, gallery tiles).
- `cd agent-env-mcp-server && npm run verify:docs` -> **PASS**.
- `cd console && npm test` -> **PASS**, exit 0 (full 88-suite chain, including
  `skills-extension.test.ts`, `mcp-apps.test.ts`, host smoke and site suites).

## 4. Limits

- `resources/list` is unpaged in the SDK's `SkillSource.listResources` contract;
  it now carries every published skill file and directory. The catalog is
  bounded per skill by the existing skill limits (200 files and 2 MiB), and
  excluded content stays out.
- The namespace root `skill://mcp-aio` is intentionally not listed by
  `resources/list` (the SDK filters to the `skill://mcp-aio/` base root); it
  remains browseable through `resources/directory/read`.
- No real host UI flow was run for this change; the checks are the existing
  offline Skills suite plus the repository gates.
