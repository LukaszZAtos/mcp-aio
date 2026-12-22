# R415 (T143): MCP Apps view action guard

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). Round-37 item T143 maps to
R415 in the task table. No publish, tag or force push. No product code changed:
the three offline tests pin behavior that already held. 385 tools in 52 groups,
88 suites, 20 hosts, 7 profiles, setup defaults, thresholds and prefix hashes
stay unchanged. No approval mechanism or host capability was added or widened
(D39 stays out).

## 1. Sources checked (all read 2026-12-21)

| Source | What it documents |
| --- | --- |
| [Round 37 research](../research/round37-2026-12.md) | Task T143 / R415 asks for offline proof that an MCP Apps view cannot download a file, open an external link or navigate without the host approval contract. |
| [MCP Apps guide](../mcp-apps.md) | The eight views are read-only, self-contained HTML; R302 already forbids downloads, navigation, external URLs, nested frames and relay; D17/D28-A keep the views read-only and D39 keeps external links/file downloads behind an owner decision. |
| [views.ts](../../agent-env-mcp-server/src/mcp-apps/views.ts) | Shared `COMMON_JS` sends only `ui/initialize`, `ui/notifications/initialized` and `tools/call` over `window.parent.postMessage`; it has no download, external-link or navigation helper. Every render script uses escaped text or `textContent` with no navigation primitive. |
| [readonly-guard.ts](../../agent-env-mcp-server/src/mcp-apps/readonly-guard.ts) and [spec.ts](../../agent-env-mcp-server/src/mcp-apps/spec.ts) | R302/R409 runtime guard classifies App/UI calls and refuses side effects; spec constants define the eight resources and the single `ui://mcp-aio/` namespace. |
| [mcp-apps.test.ts](../../tests/mcp-apps.test.ts) | Existing 88-suite MCP Apps test reads all eight view documents through `resources/read`, runs the real shared script in a fake host harness, and already checks the R302 static view patterns. |
| [R302 proof](r302-t81-apps-readonly-guard.md) | Earlier static view guard for no download, top navigation or external URL; this proof pins the file/link action names and host capability boundary explicitly. |
| [Inspector advisory GHSA-pm8r-w6jq-59hg](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-pm8r-w6jq-59hg) and [MCP Apps spec](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx) | `ui/download-file` and `ui/open-link` are host-mediated requests; hosts advertise `downloadFile` and `openLinks` in the `ui/initialize` result and may require approval. The advisory covers a view starting navigation while an async file-download approval is pending; these views never start such an action. |

## 2. Changes shipped

- `console/tests/mcp-apps.test.ts` (existing suite, 88 suites stay 88):
  adds one deterministic R415 block over all eight real `resources/read` view
  documents and the existing view harness, with the three round-37 cases.
  No new suite, dependency, live network or sleep.
- `console/docs/continuous-improvement-tasks.json`: marks T143 / R415
  `landed`, raises round 37 `landed` from 3 to 4, and records the three tests.
- `console/CHANGELOG.md`: adds the R415 / T143 Unreleased entry.
- No product source file changed. The views already expose no file, link or
  navigation action; the tests fail if a later change adds one or bypasses the
  host approval boundary.
- Added this proof file (`git add -f`; `console/docs/proof/` is ignored).

## 3. Tests: what each pins, what it would catch, and code status

Run from `console/`: `npx tsx tests/mcp-apps.test.ts`.

| Test | What it asserts | A change that would make it fail | Code status |
| --- | --- | --- | --- |
| R415 case 1: view HTML has no `download-file` or `openLink` action | Every one of the eight `ui://` view HTML documents contains none of `ui/download-file`, `download-file`, `downloadFile`, `ui/open-link` or `openLink` (case-insensitive over the complete document, including inline scripts). | Adding a `ui/download-file` or `ui/open-link` request, a `downloadFile`/`openLink` method, a matching action label or a future host action helper to any view would make the token assertion fail. | Already held; no fix needed. The shared script and all view scripts have no file or external-link action. |
| R415 case 2: no navigation action can bypass host approval | Every view HTML contains no `document.location`, `window.location`, bare `location` navigation, `window.open`, `<a href>`, `<form>`, `formaction`, meta refresh, top/opener/parent location or history navigation. Each view initializes without requesting `downloadFile` or `openLinks` in `appCapabilities`. Then, even when the host advertises `hostCapabilities: { downloadFile: {}, openLinks: {} }`, a hostile tool result with `downloadFile`, `downloadUrl`, `openLink`, `url`, `href` and `navigate` fields produces only `ui/initialize`, `ui/notifications/initialized` and read-only `tools/call` messages: no `ui/open-link` or `ui/download-file`, no third-party post and one local render. | Adding a direct navigation primitive, an anchor/form/meta refresh, or a view-sent link/file action that skips host mediation would fail the static patterns or the runtime method allowlist. | Already held; no fix needed. The view has no navigation primitive, CSP keeps `form-action 'none'`, and the shared script only sends JSON-RPC to the pinned host parent. |
| R415 case 3: a host that does not advertise the approval capability receives no file action at all | Each view receives a `ui/initialize` result with `hostCapabilities: {}` (no `downloadFile`, no `openLinks`), then a hostile tool result with `downloadFile`, `downloadUrl`, `file` and `openLink` fields. The host receives zero `ui/download-file` requests and no file, download or open-link method after the result. The view API exposes no `downloadFile`, `download`, `openLink` or `openExternalLink` function, and no third-party target is called. | Adding a file action that runs without checking host capability, exposing a download function on `window.__mcpApps`, or turning a tool-result file/URL field into a host request would fail the runtime call, API or third-party assertions. | Already held; no fix needed. The view never sends `ui/download-file` or `ui/open-link`, so a host without those capabilities receives no file action; tool-result fields are only local render data. |

Red/green check: the three tests pass against the unchanged product code
(`npx tsx tests/mcp-apps.test.ts`, exit 0, `ALL MCP APPS TESTS PASSED`). No
hole was found, so there was no product fix and no capability or approval
contract change.

## 4. Local gates

All commands ran locally from the repository checkout on 2026-12-21 (Node
`v24.22.1`, Linux). No gate, test, threshold or budget was changed.

| Check | Result | Measured values |
| --- | --- | --- |
| `cd console && npx tsx tests/mcp-apps.test.ts` | exit 0 | `ALL MCP APPS TESTS PASSED` |
| `cd console && npm test` | exit 0 | `NPMTEST_RC:0`; full suite passed, 88 suites unchanged |
| `cd console && npm run lint` | exit 0 | `tsc --noEmit` clean |
| `cd console && npm run security:scan` | exit 0 | high=0 medium=113 files=385 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `cd console && npm run verify:generated` | exit 0 | 12/12 artifacts fresh |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 | 29 files, 171 links, 27 numbers, 88/88 documented tools, 385 tools in 52 groups |
| `MCP_AIO_DIR=. npm run check:facts` | exit 0 | 385 tools, 52 groups, 20 hosts, 88 suites, 7 profiles, version 0.1.75 |
| `git diff --check` | exit 0 | clean |

The known site checks that need a missing deploy credential were not touched.

## 5. CI

- Commit `b1ef428f` was pushed to `main` after `git pull --rebase --autostash
  origin main` (upstream had added `d5c72bce`, the R410 proof CI update,
  which was kept).
- Push run [50808828818](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50808828818)
on `b1ef428f` (`CI`, `push`): completed `success`, 23/23 jobs passed,
including `Operator console`, `Console widths`, `Documentation claims`,
Node 20/22/24, `Dependency and surface scan`, `Root site`, `Real Docker`,
`Real Chromium` and `Site release sync`.
- Companion push runs on `b1ef428f`: `Server startup and memory gate`
[50808828599](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50808828599)
success, `Distribution`
[50808828754](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50808828754)
success, `Lighthouse`
[50808828686](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50808828686)
success, and `Site version`
[50808829281](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50808829281)
failure only in the two known deploy-credential jobs.
- Check-runs for `b1ef428f593d04783c1b5b22747e7439d9b5d441`: 30 total,
28 `completed:success`, 2 `completed:failure`. The two failures are the
known Site version jobs `Page against the repository` and
`Deploy production site` in run `50808829281`, which stay red on the
missing deploy credential; they were not touched.
