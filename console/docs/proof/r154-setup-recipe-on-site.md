# R154 proof — `/.well-known/mcp-setup.json` in the zero-config section

Date: 2026-12-17. Version stays 0.1.72; 399 tools in 53 groups; 88 test suites.
Production: https://mcp-aio.freebuff.site (deployed 2026-12-17T23:37:31.187Z from
commit `b7f1a92`, workflow cleanup `1478092`).

## What the page shows

`GET /.well-known/mcp-setup.json` (R144, built by
`console/agent-env-mcp-server/src/lib/setup-recipe.ts`) is now named in the
existing lazy `#zero-config` block inside `#start`:

- one sentence in all six languages (`recipe` field, `data-zero-config-recipe`):
  the agent can fetch `/.well-known/mcp-setup.json` without a token; the
  document returns the connection recipe with the MCP endpoint, OAuth 2.1
  metadata, scope `mcp:call`, the profile and next steps. The sentence mirrors
  `setup-recipe.ts` (`version: 1`, `server`, `headers`, `auth` with OAuth 2.1
  and `mcp:call`, `profile`, `resources`, `next`) and promises no tool list,
  secrets, host names or admin access;
- the first `#start` step also names the recipe next to `/server-card`;
- a fourth copyable block `setup-json` (`.well-known/mcp-setup.json`) shows
  `curl -s https://your-server.example/.well-known/mcp-setup.json`; the same line is
  documented in `console/docs/self-setup.md`;
- no new site image, no hero or gallery change, no navigation change; main JS,
  EN and PL budgets stay unchanged.

`console/tests/site-start-data.test.ts` asserts the fourth block against
`console/docs/self-setup.md`, the token-free command, the `setup-recipe.ts`
fields, the recipe sentence in six languages (no Polish diacritics outside PL,
no `admin` promise), the fourth rendered `pre`/Copy button and the labelled
`data-zero-config-recipe` paragraph.

## Build and budget

| Check | Result |
| --- | --- |
| `npm run typecheck` (site) | pass |
| `npm run build` | pass, `check-budget: within budget` |
| Main JS | `100 kB gzip of 100 kB` (unchanged) |
| EN page | `112.2 kB gzip of 120 kB` (unchanged) |
| PL page | `126.7 kB gzip of 155 kB` (unchanged) |
| `npm run check:facts` | pass, 0.1.72 with 399 tools in 53 groups, 88 test suites |
| `cd console && npx tsx tests/site-start-data.test.ts` | pass: R141/R154 zero-config block, 4 documented command blocks, 6 languages, render, copy and keyboard checks |
| `cd console && npm run lint && npm run i18n:gate` | pass, 96 allowlisted texts, 3 allowlisted paths |
| `cd console && npm run security:scan` (after last rebase) | pass, high 0, medium 74, files 281, packages 394; `docs/proof-security/dependency-scan.md` regenerated and unchanged against HEAD |

## Live checks

Run on 2026-12-17 against https://mcp-aio.freebuff.site with headless Chromium
(Playwright) and axe-core, after the production deploy with the built Worker.

| Check | Result |
| --- | --- |
| `node r154-proof.mjs https://mcp-aio.freebuff.site` | pass, 6/6 rows (`ok: true`, `failed: 0`) |
| EN/PL at 1440 and 391 | axe 0, page overflow 0, zero-config overflow 0, `#start` overflow 0; exact 4 command blocks, 3 agent steps, 4 copy buttons, localized title, recipe sentence present, human approval note, no raw token, no `npx`, no Polish diacritics outside PL |
| 1024 px EN/PL | `#start` overflow 0, zero-config 48–976 px, zero-config overflow 0, two columns side by side (73–500 and 524–951 px). Page-level overflow 73 px EN / 188 px PL comes from the existing header below `lg` (out of scope, same as R134) |
| `node qa-r133.mjs https://mcp-aio.freebuff.site --worker-preload` | `totalChecks: 19`, `failed: 0`, `overflowMax: 0`, `consoleErrors: 0`, `axe: 0`; language switch passes |
| Lighthouse run [50185066406](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50185066406) (workflow_dispatch on `1478092`, production deployed) | success, 7/7 URLs within budget (`lighthouserc.json` assertions pass) |
| CI on the proof commit | dispatched after the proof push; result in the agent report |

The sandbox could not reach `https://your-server.example/.well-known/mcp-setup.json`
directly (connect timed out at proof time); the route fields are checked in
`setup-recipe.ts`, `console/tests/server-card.test.ts` and the R144 proof
`console/docs/proof/r144-mcp-setup-json.md`.

## Screenshots

- [r154-zero-config-en-1440.png](r154-zero-config-en-1440.png)
- [r154-zero-config-en-390.png](r154-zero-config-en-390.png)
- [r154-zero-config-pl-1440.png](r154-zero-config-pl-1440.png)
- [r154-zero-config-pl-390.png](r154-zero-config-pl-390.png)

Screenshots were inspected: the recipe sentence sits under the intro paragraph
and the fourth block (`.well-known/mcp-setup.json` with `curl -s ...` and its
Copy button) sits under the Hermes block; at 391 the content stacks and the
long curl command wraps inside the `pre`.
