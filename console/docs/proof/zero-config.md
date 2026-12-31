# R141 proof — zero-config agent setup in `#start`

Date: 2026-12-17. Version stays 0.1.72; 399 tools in 53 groups; 88 test suites.
Production: https://mcp-aio.freebuff.site (deployed 2026-12-17T19:29:44.835Z from
commit `e9f23d6`, workflow cleanup `7eda8fc`).

## What the page shows

`#start` opens with the `#zero-config` block (`data-start-zero-config`) placed
inside the existing lazy `#start` chunk, so the navigation, initial page and
main JS budget do not change. It contains:

- what the agent does itself: first-connection `instructions` in `initialize`,
  the connection block in `/server-card` and `/.well-known/ai-catalog.json`,
  `setup` with dry-run default and `--apply` (0600 backup, never a token
  value), `doctor --host <id>`, and `next_step` on 401, 403 and profile errors;
  `tool_search` before any tool lookup and `submit_feedback` when a tool is
  missing;
- what the human does: approve on the browser consent page (console sign-in,
  client name and scopes, Approve); only as a fallback create an `aenv_` token
  with `mcp:call` in the console and keep it in `AENV_TOKEN` (or
  `~/.hermes/.env` for Hermes Agent), never in a config file;
- three copyable command blocks taken from the current repository docs
  (`console/docs/hosts/README.md`, `console/docs/hosts/hermes.md`):
  - built checkout `agent-env-mcp-server/`: `node dist/index.js setup --print
    --json`, `node dist/index.js setup --host cursor --apply --json`,
    `node dist/index.js doctor --host cursor`;
  - `console/bin/entrypoint.mjs` / Docker: `node console/bin/entrypoint.mjs
    setup --print --json`, `docker run --rm -v "$PWD:/work" -w /work
    mcp-aio-console:ci setup --host cursor --apply --json`;
  - Hermes Agent: `hermes mcp add mcp-aio --url
    https://your-server.example/mcp?profile=gateway`, `hermes mcp test mcp-aio`.

The block promises no `npx` (the npm package is not published) and no
`/.well-known/mcp-setup.json` (it exists only in the R132 research plan, not in
the repository). It does not describe the parallel R140 changes (one consent
screen, `scope="mcp:call"` in 401). The three `#start` steps and the host note
were rewritten in all six languages (EN, PL, DE, ES, FR, UK) to lead with
OAuth 2.1 and agent self-setup; the four host cards stay. Non-PL catalogs keep
no Polish diacritics.

## Build and budget

| Check | Result |
| --- | --- |
| `npm run typecheck` (site) | pass |
| `npm run build` | pass, `check-budget: within budget` |
| Main JS | `100 kB gzip of 100 kB` (unchanged) |
| EN page | `112.2 kB gzip of 120 kB` (unchanged) |
| PL page | `126.7 kB gzip of 155 kB` (unchanged) |
| `npm run check:facts` | pass, 0.1.72 with 399 tools in 53 groups, 88 test suites |
| `cd console && npx tsx tests/site-start-data.test.ts` | pass: R141 zero-config block, 3 documented command blocks, 6 languages, render, copy and keyboard checks |
| `cd console && npm run lint && npm run i18n:gate` | pass, 96 allowlisted texts, 2 allowlisted paths |
| `cd console && npm run security:scan` (after last rebase) | pass, high 0, medium 73, files 280, packages 394; `docs/proof-security/dependency-scan.md` regenerated and unchanged against HEAD |

## Live checks

Run on 2026-12-17 against https://mcp-aio.freebuff.site with headless Chromium
(Playwright) and axe-core.

| Check | Result |
| --- | --- |
| `node r141-proof.mjs https://mcp-aio.freebuff.site` | pass, 6/6 rows (`ok: true`, `failed: 0`) |
| EN/PL at 1440 and 391 | axe 0, page overflow 0, zero-config overflow 0, `#start` overflow 0; exact 3 command blocks, 3 agent steps, 3 copy buttons, localized title, human approval note, no raw token, no `npx`, no Polish diacritics outside PL |
| 1024 px EN/PL | `#start` overflow 0, zero-config 48–976 px, zero-config overflow 0, two columns side by side (73–500 and 524–951 px). Page-level overflow 73 px EN / 188 px PL comes from the existing header below `lg` (out of scope, same as R134) |
| `node qa-r133.mjs https://mcp-aio.freebuff.site --worker-preload` | `totalChecks: 19`, `failed: 0`, `overflowMax: 0`, `consoleErrors: 0`; hero language switch passes (18/18 page cases plus switch) |
| Lighthouse run [50138756117](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50138756117) (workflow_dispatch on `7eda8fc`, production deployed) | success, 7/7 URLs within budget (Performance 95, Accessibility 100, Best practices 100, SEO 100) |
| CI on the pushed commit | dispatched after the proof push; result in the agent report |

## Screenshots

- [zero-config-en-1440.png](zero-config-en-1440.png)
- [zero-config-en-390.png](zero-config-en-390.png)
- [zero-config-pl-1440.png](zero-config-pl-1440.png)
- [zero-config-pl-390.png](zero-config-pl-390.png)

Screenshots were inspected: at 1440 the block shows the agent steps and the
human approval note on the left and the three command blocks with Copy buttons
on the right; at 391 the content stacks and long commands wrap inside the `pre`.
