# Hermes Agent host card and MCP instructions: live proof (R134)

R134 adds Hermes Agent (Nous Research) as the seventh host in `#connect` and
the fourth card in `#start`. The host lives in `src/connect-hosts-d.ts` with
two copyable options: the `mcp_servers` YAML for `~/.hermes/config.yaml` and
the `hermes mcp add` CLI steps. `src/start-data.ts` exports the same two
blocks for the Hermes Agent card, and `src/sections/Start.tsx` lays out the
four cards in a two-column grid from `md`. `console/docs/hosts/hermes.md`
documents the exact YAML, the `AENV_TOKEN` entry in `~/.hermes/.env`, the
default Streamable HTTP transport (`transport: sse` only for legacy SSE),
CLI auth (`--auth header` stores `MCP_<NAME>_API_KEY` in `.env`, `--auth oauth`
plus `hermes mcp login`), `remove`, and the `enabled`, `timeout`,
`connect_timeout`, `tools.include` and `tools.exclude` keys, with links to the
official Hermes Agent MCP, config reference, CLI and configuration docs.

The YAML is exactly:

```yaml
mcp_servers:
  mcp-aio:
    url: "https://your-server.example/mcp?profile=gateway"
    headers:
      Authorization: "Bearer ${AENV_TOKEN}"
```

The token stays in `~/.hermes/.env`; the YAML contains only
`${AENV_TOKEN}` (Hermes also accepts `${env:AENV_TOKEN}`). All visible copy is
in the six i18n catalogs (EN, PL, DE, ES, FR, UK); the product name is not
translated and non-PL catalogs have no Polish diacritics.

## Live checks on 2026-12-17

Production: `https://mcp-aio.freebuff.site` (site
`3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production published), deployed on
2026-12-17 17:26:26 UTC from commit `c28084e` (deploy operation
`80e08c0c-2daa-48a0-8e3f-b42a9c197c4c`). Browser: headless Chromium via
Playwright; axe-core 4.14.1 from the console dependencies.

- **18/18 live cases** (6 languages x 3 widths: 1440x900, 390x844, 320x700)
  from the existing round QA runner: `failed: 0`, axe-core 0 violations,
  0 px document overflow, 0 console errors, 0 failed responses; the EN -> DE ->
  UK header switch requested only `console-overview-de-1280.avif` and
  `console-overview-uk-1280.avif` and kept the preload and hero in the active
  language.
- **Hermes Agent card, 4 live cases** (EN and PL at 1440x900 and 390x844):
  the card renders `Hermes Agent`, `~/.hermes/config.yaml` and
  `hermes mcp add`; both `<pre>` blocks match the exact YAML and CLI text
  above (`${AENV_TOKEN}` present, no raw `aenv_` token); two copy buttons are
  present; no Polish diacritics appear in the EN card; axe-core 0 violations;
  0 px page overflow, 0 px card overflow and 0 px `#start` overflow; 0 console
  errors and 0 failed responses.
- **`#start` at 1024 px** (EN and PL, 1024x768): the `#start` section is
  1024 px wide with 0 px internal overflow; all four cards fit inside
  48..976 px in a 2x2 grid (`claude-code` and `cursor-vscode` on the first
  row, `codex` and `hermes-agent` on the second row). The shared header sits
  outside `#start` and is not part of this check.
- **`#connect` host tab** (live EN at 1440x900): the `Hermes Agent` tab exists,
  clicking it selects the tab and shows the exact YAML and CLI blocks; the
  host note mentions `~/.hermes/config.yaml` and `~/.hermes/.env`; no raw token
  is rendered.
- **Screenshots** (live production, Hermes Agent card, taken on 2026-12-17):
  - [`hermes-agent-en-1440.png`](hermes-agent-en-1440.png)
  - [`hermes-agent-en-390.png`](hermes-agent-en-390.png)
  - [`hermes-agent-pl-1440.png`](hermes-agent-pl-1440.png)
  - [`hermes-agent-pl-390.png`](hermes-agent-pl-390.png)
- **Lighthouse** (`lighthouse.yml`): LIGHTHOUSE_RESULT
- **Gates before the commit**: `npm run typecheck`, console `npm run lint`,
  `npx tsx tests/site-start-data.test.ts` (extended existing suite; total 88
  suites, no new suite), `npm run build` with `check-images` and
  `check-budget` (main JS 100/100 kB gzip; EN page 112.2/120 kB; PL page
  126.7/155 kB; page images per language unchanged), `npm run check:facts`
  (0.1.72, 399 tools in 53 groups, 88 suites), console `npm run security:scan`
  after the last rebase (high 0, medium 72, 279 files, 394 packages; the
  report `console/docs/proof-security/dependency-scan.md` is current and
  unchanged because no dependency changed), and `agent-env-mcp-server`
  `npm run verify:docs`. Version stays 0.1.72, 399 tools, 53 groups; no budget
  or gate threshold was raised; no publish, tag or force push.
- **Lighthouse** (`lighthouse.yml`, run
  [50114108451](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50114108451),
  completed 2026-12-17 after the production deploy): **success, 7/7 URLs**
  passed the unchanged thresholds (root, PL, DE, ES, FR, UK and the 404 page;
  median of 3 runs; performance >= 95, accessibility 100, best practices 100,
  SEO 100).
