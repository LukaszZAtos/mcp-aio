# Site captures job (R296)

**Job:** `Fetch the five captures` in `.github/workflows/site-captures.yml`
**Date:** 2026-12-19
**Scope:** retire the dead external capture URL, use the committed repository screenshots for all six languages, and keep the job green without turning it into a no-op.

## External source: observed response

The old job downloaded these five URLs with `curl`:

- `https://mcp-aio.freebuff.site/captures-tmp/console-overview.png`
- `https://mcp-aio.freebuff.site/captures-tmp/console-catalog.png`
- `https://mcp-aio.freebuff.site/captures-tmp/console-fleet.png`
- `https://mcp-aio.freebuff.site/captures-tmp/console-coordination.png`
- `https://mcp-aio.freebuff.site/captures-tmp/console-dojo.png`

All five returned the same response on 2026-12-19:

| Field | Observed value |
| --- | --- |
| HTTP status | `200` |
| Final URL | same as the requested URL, `redirects=0` |
| `content-type` | `text/html` |
| Byte size | `54686` |
| First bytes | `<!doctype html>\n<html lang="en">` (`3c 21 64 6f 63 74 79 70 65 20 68 74 6d 6c 3e 0a 3c 68 74 6d 6c 20 6c 61 6e 67 3d 22 65 6e 22 3e`) |
| Page title | `MCP-AIO: the most complete working environment for an MCP agent` |

The response is the deployed site's HTML app shell (SPA fallback), not an
image, an error page, JSON, a captcha or a login wall. The old workflow comment
already said `/captures-tmp` was a temporary hosting folder for the first
0.1.49 capture run and that a later deploy removes it. The source is dead for
this purpose; retrying it cannot produce captures.

## Decision

Retire the external source. Do not retry a URL that returns HTML.

The job now uses the repository screenshots under
`console/docs/proof-i18n/shots/`. They cover the five views in all six
languages:

| Capture | Source file pattern | Languages |
| --- | --- | --- |
| overview | `overview-<lang>-1440.png` | EN, PL, DE, ES, FR, UK |
| catalog | `mcp-catalog-<lang>-1440.png` | EN, PL, DE, ES, FR, UK |
| fleet | `mcp-fleet-<lang>-1440.png` | EN, PL, DE, ES, FR, UK |
| coordination | `coordination-hub-<lang>-1440.png` | EN, PL, DE, ES, FR, UK |
| dojo | `dojo-<lang>-1440.png` | EN, PL, DE, ES, FR, UK |

That folder is ignored by `.gitignore` for routine width-proof runs. The 30
files above were force-added (`git add -f`) so a clean CI checkout has the
fallback source. `console/docs/proof/r296-fetch-captures.md` records this.

`scripts/site-captures.mjs` runs first in the job and:

- reads all 30 source screenshots and fails loudly if one is missing, is not a
  PNG, has the wrong dimensions or is smaller than 100000 bytes;
- writes the 30 validated captures to the generated captures folder under
  public/images as `console-<view>-<lang>.png` and checks each copy again,
  including its SHA-256 against the source;
- writes a generated JSON manifest in the same output folder with the sources,
  bytes, dimensions and hashes;
- checks that `src/content.ts` (`SHOT_LANGS`), `src/hero.generated.json` and
  `src/console-gallery.generated.json` all list the six languages EN, PL, DE,
  ES, FR, UK;
- checks the six committed localized hero screenshots
  `public/images/hero/console-overview-<lang>.png` as valid 2880x1800 PNGs
  with the bytes and SHA-256 recorded in `src/hero.generated.json`.

The job then runs `bun run build`. That generates the responsive WebP/AVIF hero
steps from the six committed repository hero screenshots and runs
`scripts/check-images.mjs` and `scripts/check-budget.mjs`. `check-images.mjs`
already fails when a language is missing from the hero, the responsive set or
the gallery. Thus the page keeps all six languages and a broken or missing
capture fails the job. The job no longer commits or pushes files; its output is
validated in the runner, and the committed source screenshots are the durable
fallback.

## How to restore an external source later

1. Host the five PNGs at a stable URL that is not a temporary deploy folder.
   Do not use `/captures-tmp`.
2. Add the fetch back as a small explicit step or script branch with:
   - bounded retry with backoff for 5xx, timeouts and rate limits;
   - `content-type: image/png` check;
   - PNG magic-byte check (`89 50 4e 47 0d 0a 1a 0a`) and IHDR dimension check;
   - the 100000-byte minimum check;
   - an error message that names the URL, HTTP status, content type, byte size
     and first bytes, and does not write the bad file into the capture folder.
3. Keep the committed six-language repository screenshots as the fallback and
   keep the six-language check. Never drop a language or replace the job with
   a silent no-op.
4. Update this document and the proof with the new URL and an observed sample
   response.

## Related

- `console/docs/ci-concurrency.md` describes the concurrency group for this
  workflow.
- `scripts/check-images.mjs` owns the build-time image and language check.
- `scripts/responsive-images.mjs` generates the responsive hero steps.
