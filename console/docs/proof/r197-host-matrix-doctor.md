# R197 — host support matrix and extension-aware doctor/setup (F2)

Date: 2026-12-18. Repo `LukaszZAtos/mcp-aio`, branch `main`. Version 0.1.72,
381 tools / 52 groups / 88 suites unchanged; no new MCP tools, no gate or
threshold changes, no publish/tag/force push.

## What changed

- `agent-env-mcp-server/src/lib/host-matrix.ts` and its mirror
  `console/agent-env-mcp-server/src/lib/host-matrix.ts`: versioned matrix
  (`HOST_MATRIX_CHECKED = '2026-12-18'`) for all 14 setup hosts with minimal
  and verified version, Apps / OAuth Client Credentials / EMA / Skills / Tasks /
  Events support, default protocol era, known bugs, sources and recommendation
  builders.
- `doctor.ts` (both copies): with `--host` it prints `host support`,
  `host protocol` and `host advice` lines and adds `hostMatrix` to JSON. Without
  `--host` the text output and JSON shape are unchanged.
- `setup-installer.ts` (both copies): `setup` notes include the same host
  support summary and advice; still writes only with `--apply`.
- `agent-env-mcp-server/scripts/doctor-config.test.mjs`: R197 test checks the
  matrix rows for Kiro, Inspector, Claude Code, Codex, Cursor and VS Code,
  `doctor --host kiro --json` recommendations, the text lines and the unchanged
  output without `--host`. Existing 14-host `doctor-config.test.mjs` and
  `verify-install.mjs` flows are unchanged.
- `console/docs/host-matrix.md` (new), `console/docs/doctor.md` (short note),
  `console/CHANGELOG.md` (entry under 0.1.72). `console/docs/hosts/inspector.md`,
  `console/docs/hosts/kiro.md`, `console/docs/hosts/README.md` were not edited (R196).

## Sources checked live on 2026-12-18

- MCP extension client matrix: https://modelcontextprotocol.io/extensions/client-matrix
- Kiro row (CLI 3.10.1 / IDE 1.7.2): PR #3642
- Inspector without Client Credentials: PR #3655; docs update PR #3656
- Inspector releases 2.19.0 (2026-12-11) and 2.20.0 (2026-12-18)
- Inspector protocol eras (`legacy` default, `auto`/`modern`): protocol-eras doc
- Kiro CLI 3.10.3 issue #12852 (open, 2026-12-15)
- mcpclients.dev probes checked 2026-12-08: Claude Code 2.1.339, Codex 0.174.0,
  Cursor 3.33.23, VS Code 1.149.0; Kiro 3.9.0 probe marks Tasks/Apps as not
  documented, so the official client matrix PR #3642 is used for Kiro.

## Matrix summary

| Host | Min | Verified | Apps | CC | EMA | Skills | Tasks | Events | Era |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Kiro | CLI 3.10.1 / IDE 1.7.2 | CLI 3.10.3 | partial | yes | yes | yes | yes | no | auto |
| Inspector | 2.19.0 | 2.20.0 | yes | no | yes | yes | yes | yes | legacy |
| Claude Code | 2.1.332 | 2.1.339 | no | no | yes | yes | yes | no | auto |
| Codex | 0.174.0 | 0.174.0 | no | no | partial | no | no | no | auto (stdio) |
| Cursor | 3.33.23 | 3.33.23 | yes | no | no | no | no | no | auto (HTTP) |
| VS Code | 1.147.0 | 1.149.0 | yes | no | yes | yes | yes | no | legacy |

Hosts not listed in the official matrix (Windsurf, Gemini CLI, Copilot CLI,
Zed, Continue) stay `unknown` with no guessed version; Claude Desktop and Goose
list Apps only; Hermes lists Events webhook only.

## Checks

- `cd agent-env-mcp-server && npm run build` — exit 0.
- `node --test scripts/doctor-config.test.mjs` — 17 tests, 17 pass, 0 fail
  (includes R197 matrix test and all existing 14-host tests).
- `cd console && npm run lint` — exit 0.
- `cd console && npm run build` — exit 0
  (`server.mjs=3603.2KiB`, `stdio.mjs=5055.9KiB`).
- `cd console && npm run i18n:gate` — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (`29 files`,
  links/anchors/claims/console counts pass).
- `npm run check:facts` — exit 0 (0.1.72, 381 tools in 52 groups, 88 suites).

- Full `npm test` in `console/` — exit 0 on the pre-rebase tree and again after
  the rebase on `5de68a59` (R194/R198/R200 and the site deploy proof), 88 suites
  (`PASS R103 host smoke` at the end; `p3` removed after the run).
- `cd console && npm run security:scan` — exit 0
  (`high=0 medium=74 files=288 packages=391` after the rebase on `5de68a59`;
  the baseline files were 287/288 on the updated main).
- `cd agent-env-mcp-server && npm test` — exit 0 (build, `test:gate` with
  `doctor-config.test.mjs`, `verify:registry`, `verify:docs` with 29 files,
  smoke). An earlier run failed only on three plain host paths in this proof
  and on the tarball file count: the new module adds three built files
  (`host-matrix.js`, `.d.ts`, `.js.map`), so `agent-env-mcp-server/docs/getting-started.md`
  now states 303 files instead of 300 (measured by `npm pack`). The run was
  repeated after both fixes.
