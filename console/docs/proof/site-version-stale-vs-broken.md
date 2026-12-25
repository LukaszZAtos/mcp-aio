# R338 — the live site check tells stale apart from broken (proof)

Date: 2026-12-25. Started from `main` at `b89c1774`. Root package version 0.1.0
(the console keeps its own version). No page content, tool, count, threshold,
Lighthouse budget or past proof was changed.

## Before picture, from the runs themselves

`Site version` was red on every run of `main`, pushes and the daily schedule
alike, and no run could ever turn it green:

| run | event | head | `Deploy production site` | `Page against the repository` |
| --- | --- | --- | --- | --- |
| 51787709099 | schedule | `b89c1774` | skipped (schedule) | **failure** |
| 51781351063 | push | `b89c1774` | **failure** at `Deploy with Freebuff Sites` | **failure** |
| 51781159404 | push | `805d7402` | failure | failure |
| 51780869016 | push | `52aadca6` | failure | failure |
| 51780597243 | push | `5c41a9d6` | failure | failure |
| 51780147399 | push | `f83b3eb8` | failure | failure |
| 51779806400 | push | `5729e816` | failure | failure |
| 51589708521 | schedule | `df95f6b6` | skipped | failure |

Why it could not converge: `deploy` runs `scripts/deploy-site.mjs`, which
refuses to deploy without a Freebuff Sites credential, and the repository has
none (R337, `console/docs/site-deploy.md`). Production is published by hand
with the Freebuff Sites tool, so the live build id differs from every new
commit by construction. `drift` (`needs: deploy`, `if: always()`) then compared
the live id with the id of the new commit and failed. The scheduled run is the
purest case: it has no deploy job at all and still failed.

Measured on 2026-12-25T16:34Z:

- live `https://mcp-aio.freebuff.site/?site-build-check=1`:
  `<meta name="mcp-aio-build" content="f0bd623f4bb703f2">`, entry asset
  `/assets/index-hGXA_7dw.js`;
- `main` at `b89c1774` computes `ad0b233b74aff2e5`. Verified against a pristine
  `git archive b89c1774` tree, so the id is a property of the commit and not of
  the working tree (`scripts/check-site-build.mjs` and
  `scripts/lib/site-build-id.mjs` are hashed, so a checkout with local edits
  intentionally yields a different id);
- the id is stable across repeated runs of `computeSiteBuildId` on the same
  tree.

## What changed

`scripts/check-site-build.mjs` gained `--allow-stale`, which reports a
reachable live page as `STALE` and exits 0 in two shapes: an id that differs
from the checkout, and no `mcp-aio-build` meta tag at all. Under the flag an
unreachable page, a transport error and a non-200 answer still exit 1, so a
broken deployment cannot hide behind it.

`.github/workflows/site-version.yml`:

- `deploy` job exposes `outputs.deploy_outcome: ${{ steps.deploy.outcome }}`;
- a new step `Detect the Freebuff Sites credential` sets
  `steps.credential.outputs.available` from `secrets.FREEBUFF_SITES_TOKEN` and
  writes the missing permission and `console/docs/site-deploy.md` into the job
  summary plus a run notice when it is absent. `Deploy with Freebuff Sites`
  runs only when the credential exists, so the job no longer fails on a state
  no workflow can fix while the fact stays visible in the log and the summary;
- `Live site build matches main` runs the strict check only when
  `DEPLOY_OUTCOME == success`, and `--allow-stale` otherwise, after printing
  the deploy outcome of the run.

## Evidence collected locally (worktree, base `b89c1774`)

```
$ node scripts/check-site-build.mjs
site build check
  live build id:    f0bd623f4bb703f2
  expected build:   10138b94bdd65cc3      # 10138… because this worktree has local edits
  head commit:      b89c17746c7deebc69ba934f5e05de54e87d703a
site build check: FAIL: live build f0bd623f4bb703f2 does not match main build 10138b94bdd65cc3 … (exit 1)

$ node scripts/check-site-build.mjs --allow-stale
site build check: STALE: … (exit 0)
  production is deployed manually with Freebuff Sites (console/docs/site-deploy.md); the workflow has no Freebuff Sites credential, so --allow-stale reports this instead of failing.

$ SITE_URL=http://127.0.0.1:9/ node scripts/check-site-build.mjs --allow-stale
site build check: FAIL: could not fetch http://127.0.0.1:9/?site-build-check=1: fetch failed (exit 1)
```

The four boundary cases were exercised against a throwaway local page
(`node /tmp/fake-site.mjs`, one request each):

| page served | command | result |
| --- | --- | --- |
| meta id equal to `--expected` | `--expected abc123def456abcd` | `PASS`, exit 0 |
| different meta id | `--allow-stale` | `STALE`, exit 0 |
| no meta tag | `--allow-stale` | `STALE … does not expose <meta name="mcp-aio-build">`, exit 0 |
| HTTP 500 | `--allow-stale` | `FAIL: … answered HTTP 500`, exit 1 |
| nothing listening | `--allow-stale` | `FAIL: could not fetch …: fetch failed`, exit 1 |

Pristine tree of the same commit, for the record:
`computeSiteBuildId(git archive b89c1774)` = `ad0b233b74aff2e5`.

## Risk note

The trade-off is deliberate and narrow: a reachable production build that lags
behind `main` — by a different id or by having no build meta tag yet — is now a
one-line `STALE` report in a green run, not a red run. Everything that indicates
a real defect — unreachable page, transport error, HTTP error, or drift after a
deploy this run performed — stays a failure. The
remaining red signal for a stale production site is the job summary line and the
`--wait-for-live` step that exists once a credential is configured. If a
credential is added later, the deploy step runs again by itself and the strict
comparison returns with it, without touching this workflow.

## Documentation

`console/docs/site-deploy.md` gained the R338 section that names both modes,
the reason for the flag and the manual confirmation command
(`node scripts/check-site-build.mjs` must exit 0 after a manual deploy).
