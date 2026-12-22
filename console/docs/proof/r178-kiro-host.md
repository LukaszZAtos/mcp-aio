# R178 — Kiro as a supported host (installer, doctor, docs, site)

Date: 2026-12-18. Base: `main` at `37f25c6` (R175; R173/R174/R175 present);
`git pull --rebase origin main` before push brought R177 (`e5e15d24`) and R176
(`8feb786e`), with no code conflict (only `console/CHANGELOG.md` and the
regenerated `console/docs/proof-security/dependency-scan.md` merged; tests and
scan were rerun on the merged tree). Scope: add Kiro
(AWS IDE and CLI, the successor to Amazon Q Developer CLI) as a full host like
Hermes Agent (R149/R156). Version stays 0.1.72, 392 tools in 52 groups, 88
suites, no new dependency.

## Sources checked (2026-12-18)

- [Kiro MCP configuration](https://kiro.dev/docs/mcp/configuration/): JSON
  `mcpServers`, workspace `.kiro/settings/mcp.json`, user
  `~/.kiro/settings/mcp.json` (workspace wins on the same name), remote entry
  `{ "url", "headers" }`, OAuth handled by Kiro in the browser, `${VAR}`
  expansion only for variables approved in **Mcp Approved Env Vars**,
  hot-reload on save, `disabled`/`autoApprove`/`disabledTools`, and the
  client credentials flow in Kiro CLI 3.10.1+ (`oauth.mode`,
  `oauth.clientId`, `oauth.issuer`; the secret is entered in `/mcp` and never
  written to `mcp.json`).
- [Kiro configuration](https://kiro.dev/docs/configuration/) and
  [Kiro CLI MCP](https://kiro.dev/docs/cli/mcp).
- [CLI commands](https://kiro.dev/docs/reference/cli-commands/):
  `kiro-cli mcp add --name <server> --url <url> [--scope workspace|global]
  [--oauth-mode client-credentials --oauth-client-id <id> --oauth-issuer <url>]`.

## Changes

- Installer and config generator (both mirrors kept identical:
  `console/agent-env-mcp-server/src/` and `agent-env-mcp-server/src/`):
  - `setup-installer.ts`: `SETUP_HOSTS` gains `kiro`; `SetupHost` derives it;
    aliases `kiro`, `kiro-cli`, `kiro-ide`; command in `PATH` is `kiro-cli`;
    paths user `~/.kiro/settings/mcp.json` (`--scope user`) and
    `.kiro/settings/mcp.json` (`--scope project`, default), plus `--config`;
    format `json`, key `mcpServers`; entry `{ url }` for OAuth (no `type`), and
    `{ url, headers: { Authorization: "Bearer ${AENV_TOKEN}" } }` only with
    `--token-env` (or the named variable); `--apply` merges `mcpServers` without
    touching other servers or top-level keys and keeps a 0600 backup;
    `--oauth-client-id` writes `oauth.clientId` (never a secret); `--auth
    client-credentials` is accepted and adds a note about Kiro CLI 3.10.1+
    (client secret entered in `/mcp`, never in `mcp.json`); secret arguments
    (`--token`, `--oauth-client-secret`, ...) stay rejected without echo;
    detection from either config path or the settings directory or `kiro-cli`
    in `PATH`.
  - `hostconfig.ts`: `HOSTS` gains `kiro`; remote JSON entry `{ url, headers }`
    with `${AENV_TOKEN}` reference and optional `oauth.clientId`.
  - `config-snippets.ts`: `CONFIG_HOSTS` gains `kiro`; `config kiro` prints the
    `mcpServers` JSON: OAuth `url` only by default, token header with
    `--token-env`, `oauth.clientId` with `--oauth-client-id`.
  - `doctor.ts` uses the shared inspection: `doctor --host kiro` reports entry
    name, path, URL and auth kind (`OAuth, no authorization header` or
    `authorization header reference present (value hidden)`), never header
    values; unknown host lists `kiro` through `SETUP_HOSTS`.
  - `index.ts` help lists hosts from `SETUP_HOSTS`/`CONFIG_HOSTS`, so `kiro`
    appears in `setup`, `config` and `doctor` help/errors in both mirrors.
- Docs: new `console/docs/hosts/kiro.md` (paths, OAuth and token JSON, env var
  approval, installer/doctor, client credentials CLI step, CLI add/list/remove,
  hot-reload, limits); host lists updated in `README.md`,
  `agent-env-mcp-server/README.md`, `console/README.md`,
  `console/docs/hosts/README.md`, `console/docs/doctor.md`,
  `console/docs/self-setup.md`, and `console/CHANGELOG.md` under 0.1.72.
- Site (6 languages): Kiro card in `src/connect-hosts-d.ts` (config JSON + CLI),
  Kiro blocks in `src/start-data.ts`, Kiro notes/options and the host count
  ("eight hosts", "eight ready configs") in all six
  `src/i18n/copy/lazy-*.ts` catalogs; comments in `src/components/ConnectHosts.tsx`,
  `src/components/HostTabs.tsx`, `src/sections/Connect.tsx` updated (no layout
  change, no new route, no threshold change).
- Tests (existing files only): `console/tests/site-start-data.test.ts` (Kiro
  start blocks and connect card, 6 languages, render, no raw token, no Polish
  diacritics outside PL); `agent-env-mcp-server/scripts/doctor-config.test.mjs`
  (config for all 14 hosts, Kiro dry-run/user/project paths, merge with other
  servers, 0600 backup, token reference only, client credentials option, doctor
  and `kiro-cli` PATH detection, 14 candidates);
  `agent-env-mcp-server/scripts/verify-install.mjs` (Kiro plan/apply/doctor and
  host list).

## Verification run locally

| Check | Result |
| --- | --- |
| `cd console && npm run lint` (`tsc --noEmit`) | exit 0 |
| `cd console && npm run build` | exit 0 (`server.mjs=3590.3KiB`, `stdio.mjs=5038.8KiB`) |
| `cd console && npm run i18n:gate` | exit 0 (96 allowlisted texts, 3 allowlisted paths) |
| `cd console && npm test` | exit 0, full suite (88 suites as before); includes `site-start-data.test.ts`, `host-smoke.test.ts` and `self-improvement.test.ts` |
| `cd console && npm run security:scan` | exit 0; `high=0 medium=74 files=285 packages=394`; `console/docs/proof-security/dependency-scan.md` refreshed |
| `cd agent-env-mcp-server && npm test` | exit 0; `557 passed, 0 failed` (build, `test:gate`, `verify:registry`, `verify:docs`, `smoke`) |
| root `npm run check:facts` | exit 0: `0.1.72 with 392 tools in 52 groups, 88 test suites, 7 client profiles` |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0: links, anchors, numbers, registry and unpublished versions OK |
| root `bun run typecheck` (site) | exit 0 |
| root `bun run build` (site) | exit 0, `check-budget: within budget`; EN page 112.2 kB of 120 kB, PL page 126.6 kB of 155 kB; no threshold changed |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0: 5 host cards, 8 blocks matching docs, Kiro JSON + CLI in 6 languages, render, copy and keyboard checks |

`src/product.ts` is rewritten by the site build with the current date
(`checked: 18 Dec 2026`); the change was reverted to keep the diff scoped, and
CI builds the date itself.

## Site deploy

Deploy from this chat was refused by Sites:
`site_deployed_from_another_chat` — the live production site
`https://mcp-aio.freebuff.site` belongs to the chat "Strona produktu z repo
MCP-AIO" (`73810fb9-b7ed-4e08-8808-f07763ac7f29`). Production still serves the
previous build (`deployed_at` 2026-12-17T23:37:31.155Z, commit `b7f1a92`);
this chat did not replace it. Deploy the site from that chat, or explicitly
confirm replacing it with this chat's version. Lighthouse was not run locally;
the workflow measures the live page after a deploy.

Note: while inspecting the site, one unused R2 binding named `UNUSED` was
created on the production environment by mistake (`sites_setup` call); it is
not referenced by the site and was not deployed.
