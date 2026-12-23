# R476 — Skills extension directory browsing and research pass

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`, console version
`0.1.75`. No tool, group, profile, version, threshold or budget changed: the
surface stays 392 tools in 52 groups and 88 test suites.

## 1. Research pass (read 2026-12-23)

| Source | What it says | Decision |
| --- | --- | --- |
| [MCP roadmap](https://modelcontextprotocol.io/development/roadmap) (last updated 2026-11-16) | The next specification release is targeted for 2027-03-30 on a six-month cycle. Priorities include agentic messaging, HTTP-native transport hardening and caching, agent identity, improved primitives (tool result shape, progressive discovery, annotations) and Files WG work. | Confirms the direction, but no new stable core requirement is due now. |
| [MCP 2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog) | Stable revision: stateless Streamable HTTP, `server/discover`, MRTR, list cache hints, extensions field, standard error-code allocation. | Already implemented and covered by the existing transport/conformance suites. |
| [MCP draft changelog](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/specification/draft/changelog.mdx) | Since 2026-07-28 the draft contains only the OAuth CIMD draft-03 reference update and optional `_meta` restoration on several request/result types. | Draft only; not a server requirement for 2026-07-28. Keep on the watchlist. |
| [SEP-2640 Skills Extension, Final](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/seps/2640-skills-extension.mdx) and [Skills overview](https://modelcontextprotocol.io/extensions/skills/overview) | Final extension `io.modelcontextprotocol/skills`. Optional `directoryRead: true` capability commits the server to `resources/directory/read`. Direct children only; child directories use `mimeType: "inode/directory"`; pagination uses `cursor`/`nextCursor`; invalid or non-directory URIs return `-32602`; directory URIs have no trailing slash; cache fields `ttlMs`/`cacheScope` apply. Servers must support every directory in served skill namespaces. | Real, current and directly actionable. This repository advertised the extension but deliberately left `directoryRead` unclaimed (`console/docs/skills-over-mcp.md` previously said "No `resources/directory/read`"). Implemented in this round. |
| TypeScript SDK 2.6.0 `SkillSource` / `SkillsExtension` types in `console/node_modules/@modelcontextprotocol/server/dist/ext/skills/` | `SkillSource.readDirectory?` returns direct children and optional `nextCursor`; when present the SDK registers `resources/directory/read` and advertises `{ directoryRead: true }`. Cache hints apply to directory results. | Real, current and already installed. The feature belongs in our `createSkillsSource`, not in a new dependency or tool. |
| Pinned `@modelcontextprotocol/conformance@0.2.0` `sep-2640-skills-directory` scenario (source inspected in the npm tarball) | Checks the flag, method, result shape, `inode/directory` subdirectory, `-32602` for a non-directory URI, pagination and wire schema. It discovers a skill directory dynamically from `skills/list`. | Real, current test oracle. Previously 1 pass / 6 skipped; now 7/7 pass against the real server. |
| Open MCP SEPs read from [modelcontextprotocol/modelcontextprotocol pulls](https://github.com/modelcontextprotocol/modelcontextprotocol/pulls?q=is%3Apr+is%3Aopen+sort%3Aupdated-desc): SEP-3602 HTTPS for protected endpoints, SEP-3635 file uploads/downloads, SEP-3676 unified typed tool results, SEP-3371 extension points | All are still open/draft and not part of the released 2026-07-28 contract. SEP-3602/tool-result shape would change client expectations or need a new spec; Files is a larger draft extension. | Not adopted without a released contract and explicit scope decision; recorded for the next watchlist review. The safe, Final SEP-2640 gap was taken instead. |

## 2. What changed

- `console/agent-env-mcp-server/src/lib/skills-extension.ts`: added
  `readDirectory(uri, params)` to the Skills `SkillSource`. The directory tree
  is derived only from the published skill manifests:
  - `skill://mcp-aio` lists published skill directories;
  - `skill://mcp-aio/<skill>` lists its `SKILL.md`, root files and
    subdirectories;
  - nested directories list their direct children with `inode/directory` for
    child directories and media types for files;
  - 50 children per page, an opaque `after:` base64url cursor, deterministic
    code-point URI ordering and a `nextCursor` only on non-final pages;
  - file URIs, unknown URIs, trailing slashes and invalid cursors return
    JSON-RPC `-32602`;
  - only manifest entries appear, so candidate/demoted/rejected/secret skills,
    secret files, symlinks and unlisted files never appear.
  The SDK extension sees `readDirectory` and automatically advertises
  `directoryRead: true` and registers `resources/directory/read` with the
  existing `ttlMs: 60000` / `cacheScope: "private"` hints.
- `console/agent-env-mcp-server/src/lib/repo-skill.ts`: added
  `readRepoSkillFiles()` to read every regular file under the repository skill
  folder with safe relative paths, symlink rejection and file/total size
  bounds. `readRepoSkillMarkdown()` remains the SKILL.md accessor. The
  published repository skill now includes all its files.
- `.agents/skills/mcp-aio/references/protocol-quick-reference.md` (and the
  `.claude/skills` mirror): a real supporting reference with the modern
  transport, routing headers, standard errors, profiles and discovery safety
  notes. It gives the served repository skill a real `references/` child
  directory for `resources/directory/read` and is a useful companion to the
  main SKILL.md.
- `agent-env-mcp-server/src/lib/server-identity.ts`: `declaredExtensionsInfo()`
  now reports `{ directoryRead: true }` for Skills, so the Server Card and AI
  Catalog `remotes[0].extensionsInfo` match `server/discover`.
- `console/scripts/build-server.mts` and `console/Dockerfile`: copy the whole
  `.agents/skills/mcp-aio` folder instead of only SKILL.md.
- `console/agent-env-mcp-server/src/lib/surface-scan.ts`: scans every
  published repository-skill file as one skill input, so the new supporting
  file is covered by poisoning scanning without changing skill counts.
- `console/surface-pin.json`: refreshed for the new skill content digest
  (`skillsDigest=3f800e884f3e2227562f6ead7f65379698e4220a6138116c63429d90851119ca`,
  still 7 skills / 392 tools). `console/docs/proof-security/dependency-scan.md`
  regenerated.
- Docs: `console/docs/skills-over-mcp.md` documents the capability JSON,
  directory reads, root/subdirectory behavior, limits and invalid cases;
  `console/docs/mcp-conformance-extensions.md` records the 7/7 conformance
  result and closes the optional follow-up.
- Tests: `console/tests/skills-extension.test.ts` covers the capability flag,
  server/discover shape, namespace/skill/subdirectory listings, repository
  supporting file, 50-child pagination across two pages, invalid file/unknown/
  trailing-slash/cursor cases, secret/excluded skill absence and unchanged
  tool counts. `console/tests/agent-skill.test.ts` covers publishing and
  reading the repository supporting file through `readDirectory`.

## 3. Real run proof

A temporary untracked harness (removed before commit) started the real console from `console/server.ts` on loopback port
`4351` with a fresh `AGENT_ENV_HOME` and a random operator token, put a tiny
auth proxy on `4352`, and ran the pinned official conformance 0.2.0 scenario:

```text
$ node scripts/.r476-conformance.mjs
Running client scenario 'sep-2640-skills-directory' against server: http://127.0.0.1:4352/mcp
Results saved to /tmp/r476-conformance-directory/server-sep-2640-skills-directory-2026-12-23T07-46-51-308Z
Checks:
2026-12-23T07:46:51.675Z [sep-2640-capability-directory-read-flag       ] SUCCESS Server declared io.modelcontextprotocol/skills.directoryRead: true under capabilities.extensions.
2026-12-23T07:46:51.761Z [sep-2640-directory-read-method-registered     ] SUCCESS A server that declares directoryRead MUST support resources/directory/read on a served skill directory.
2026-12-23T07:46:51.761Z [sep-2640-directory-read-result-resources-shape] SUCCESS The result contains resources[] listing the directory’s direct children, each with at least a uri.
2026-12-23T07:46:51.761Z [sep-2640-directory-read-subdir-mimetype       ] SUCCESS A subdirectory child is listed as a directory resource (mimeType inode/directory) so clients can descend.
2026-12-23T07:46:51.783Z [sep-2640-directory-read-invalid-params        ] SUCCESS resources/directory/read on a non-directory URI MUST return -32602 (Invalid params).
2026-12-23T07:46:51.783Z [sep-2640-directory-read-pagination            ] SUCCESS nextCursor round-trips per the resources/list contract (single-page responses are conformant).
2026-12-23T07:46:51.783Z [wire-schema-valid                             ] SUCCESS Every JSON-RPC message the implementation sent is valid per the spec JSON schema for the negotiated spec version

Test Results:
Passed: 7/7, 0 failed, 0 warnings
CONFORMANCE_EXIT 0
```

The scenario discovered `skill://mcp-aio/mcp-aio` from `skills/list`, listed
its two direct children (`childCount: 2`), found subdirectory
`skill://mcp-aio/mcp-aio/references` with `mimeType: inode/directory`, and
confirmed `skill://mcp-aio/mcp-aio/SKILL.md` as a non-directory URI returns
`-32602`.

Local targeted runs:

```text
$ cd console && npx tsx tests/skills-extension.test.ts
skills-extension.test.ts: ok
$ cd console && npx tsx tests/agent-skill.test.ts
agent-skill: PASS (204 lines, 392 tools, 52 groups, 7 profiles, 21 paths, 5 commands)
```

## 4. Checks

- `cd console && npm test` -> **PASS**, exit 0 (full 88-suite run, includes
  `skills-extension.test.ts`, `agent-skill.test.ts`, `host-smoke.test.ts`,
  `poisoning-scanner.test.ts`, `server-card.test.ts` and `discovery.test.ts`).
- `cd console && npm run lint` (`tsc --noEmit`) -> **PASS**.
- `cd agent-env-mcp-server && npm run verify:docs` -> **PASS**.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> **facts match: 0.1.75 with 392 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles (local checkout)**.
- `cd console && npm run verify:generated` -> **PASS verify:generated: 20/20 artifacts fresh**.
- `cd console && npm run security:scan` -> **high=0**, `poisoningSkills=7`, `poisoningBlocking=0`, `surfacePin=match`, `surfaceManifest=match` (report updated).
- Official conformance scenario `sep-2640-skills-directory` -> **7/7 pass**, exit 0 (section 3).
