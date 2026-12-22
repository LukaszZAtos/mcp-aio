# R296 proof: retire the dead `Fetch the five captures` source

**Date:** 2026-12-19
**Commit base before change:** `1223f137` (after `git pull --rebase origin main`)

## 1. Diagnosis of the old external source

URLs checked with `curl -sS -L -D <headers> -o <body> -w ...`:

- `https://mcp-aio.freebuff.site/captures-tmp/console-overview.png`
- `https://mcp-aio.freebuff.site/captures-tmp/console-catalog.png`
- `https://mcp-aio.freebuff.site/captures-tmp/console-fleet.png`
- `https://mcp-aio.freebuff.site/captures-tmp/console-coordination.png`
- `https://mcp-aio.freebuff.site/captures-tmp/console-dojo.png`

All five results:

| Field | Observed value |
| --- | --- |
| HTTP status | `200` |
| `content-type` | `text/html` |
| Byte size | `54686` |
| Redirects | `0` |
| Final URL | same as the requested URL |
| First bytes | `3c 21 64 6f 63 74 79 70 65 20 68 74 6d 6c 3e 0a 3c 68 74 6d 6c 20 6c 61 6e 67 3d 22 65 6e 22 3e` |
| First text | `<!doctype html>\n<html lang="en">` |
| Title | `MCP-AIO: the most complete working environment for an MCP agent` |

The response is the deployed site's HTML SPA shell, not an image. It is not a
JSON error, redirect, captcha or login wall. The old workflow comment said
`/captures-tmp` was temporary for the first 0.1.49 run and a later deploy
removes it. The source is dead for this purpose. Decision: retire it, do not
retry it.

## 2. Fallback sources

The repository screenshots for the five old views and six languages are under
`console/docs/proof-i18n/shots/`:

- `overview-<lang>-1440.png`
- `mcp-catalog-<lang>-1440.png`
- `mcp-fleet-<lang>-1440.png`
- `coordination-hub-<lang>-1440.png`
- `dojo-<lang>-1440.png`

Languages: `en`, `pl`, `de`, `es`, `fr`, `uk`.

That folder is listed in `.gitignore`, so the 30 files were force-added:

```
git add -f console/docs/proof-i18n/shots/{overview,mcp-catalog,mcp-fleet,coordination-hub,dojo}-{en,pl,de,es,fr,uk}-1440.png
```

All 30 are valid 1440x950 PNGs, 120169-276152 bytes each. They are now tracked,
so a clean CI checkout has the fallback source.

The six committed localized hero screenshots
`public/images/hero/console-overview-{en,pl,de,es,fr,uk}.png` are also checked:
all are valid 2880x1800 PNGs, 780755-818681 bytes, with the bytes and SHA-256
recorded in `src/hero.generated.json`.

## 3. Job change

`.github/workflows/site-captures.yml`:

- Keeps workflow name `Site captures`, job name `Fetch the five captures`, the
  push path trigger, `workflow_dispatch` and the R294 concurrency group
  `site-captures-${{ github.workflow }}-${{ github.sha }}` with
  `cancel-in-progress: false`.
- Removes the external `curl` loop and the commit/push step.
- Uses `contents: read`.
- Runs `bun install --frozen-lockfile`, `node scripts/site-captures.mjs`, then
  `bun run build`.
- Is not a no-op: the script fails on a missing, non-PNG, wrong-size or
  too-small screenshot, regenerates the 30 captures, checks their SHA-256
  against the sources, checks all six language lists, and then the build
  generates the responsive hero set and runs `check-images` and `check-budget`.

Documentation: `console/docs/site-captures.md`. The stale claim in
`console/docs/ci-concurrency.md` that this workflow commits images was updated.

No change to `runtime.ts`, git tools, console route guards,
`context-cost-check.mts`, concurrency groups in other workflows, conformance
baseline or fixture adapter. No version bump.

## 4. Local gate results

### Job script: `node scripts/site-captures.mjs`

Exit code `0`. Output (first and last lines):

```
site-captures: external /captures-tmp source retired; using committed repository screenshots
site-captures: page languages en, pl, de, es, fr, uk; hero manifest and gallery manifest match
site-captures: valid hero public/images/hero/console-overview-en.png 2880x1800 799958 bytes sha256=4f4ffcc0296e
site-captures: valid hero public/images/hero/console-overview-pl.png 2880x1800 818681 bytes sha256=60bab8d3cbb0
site-captures: valid hero public/images/hero/console-overview-de.png 2880x1800 803507 bytes sha256=fe4603476f0b
site-captures: valid hero public/images/hero/console-overview-es.png 2880x1800 813237 bytes sha256=2d2b8a84397d
site-captures: valid hero public/images/hero/console-overview-fr.png 2880x1800 804339 bytes sha256=1c9bb1d692ea
site-captures: valid hero public/images/hero/console-overview-uk.png 2880x1800 780755 bytes sha256=76e1b8ec2163
site-captures: valid capture public/images/captures/console-overview-en.png <- console/docs/proof-i18n/shots/overview-en-1440.png 1440x950 262663 bytes sha256=1c128addd740
...
site-captures: valid capture public/images/captures/console-dojo-uk.png <- console/docs/proof-i18n/shots/dojo-uk-1440.png 1440x950 227503 bytes sha256=3c5aeb7c0673
site-captures: 30 valid PNG captures (5 views x 6 languages) generated in public/images/captures; 6 valid localized hero PNGs; languages en, pl, de, es, fr, uk
```

All 30 generated captures are re-read and validated after writing. Output
directory `public/images/captures/` is now in `.gitignore`.

### Site build (same as the job's second step)

`npm run build` exit code `0`:

```
copy-images: 6 hero captures in public/images/hero
responsive-images: wrote 0 file(s) for 6 hero languages to public/images/resp
check-images: 6 localized hero captures, 186 gallery shots across 6 languages (186 expected), 408 references, all present and checksummed in dist/client
check-budget: within budget
```

`responsive-images` wrote 0 new files because the six-language responsive set
was already current in this workspace; the job runs the same step and
`check-images` verified the 6 hero languages and 186 gallery shots in
`dist/client`.

### Other gates

- `cd console && npm test`: exit code `0` (`npmtest=0`; 88 suites, final line
  `context-ci-hook.test.ts: ok ...`).
- `cd console && npm run lint`: exit code `0` (`tsc --noEmit`).
- `npm run check:facts`: exit code `0` (`facts match: 0.1.72 with 391 tools in
  52 groups, 88 test suites, 7 client profiles`).
- Workflow YAML parsed with `js-yaml`: `yaml-ok`.
- `cd agent-env-mcp-server && npm run verify:docs`: exit code `0` (`verify:docs  29 files`, every link/anchor resolves, every number matches).

## 5. CI

First push: `be94f67b` (`fix(ci): retire the dead site capture source`).

- `Fetch the five captures` (job `155779464200`): **success**.
- `Documentation claims`, `Node 20` and `Node 22` failed on `be94f67b` because
  this doc cited the generated captures manifest JSON, which does not exist in a
  clean checkout before the script runs. The citation was removed in a follow-up
  commit. `Fetch the five captures` itself was green
  on `be94f67b`. The follow-up commit touches the workflow comment so the
  capture job runs again and reports on the final `main` commit.
