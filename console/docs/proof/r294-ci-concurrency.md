# R294 — CI concurrency: keep main-push checks

**Date:** 2026-12-19
**Base:** `main` at `a5b16d69` after `git pull --rebase origin main` (before this task's commit).
**Goal:** stop concurrent pushes to `main` from cancelling each other's CI checks.

## What changed

Eight workflow files under `.github/workflows/`:

| Workflow | Before | After |
| --- | --- | --- |
| `ci.yml` | group `ci-${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: false` | main/dispatch group per `github.sha`, `cancel-in-progress: false`; PR group per `github.ref`, `cancel-in-progress: true` |
| `distribution.yml` | group `distribution-${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: true` | main/dispatch group per `github.sha`, `cancel-in-progress: false`; PR group per `github.ref`, `cancel-in-progress: true` |
| `lighthouse.yml` | group `lighthouse-${{ github.ref }}`, `cancel-in-progress: true` | group `lighthouse-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |
| `lockfile.yml` | group `lockfile`, `cancel-in-progress: true` | group `lockfile-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |
| `site-captures.yml` | group `site-captures`, `cancel-in-progress: true` | group `site-captures-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |
| `site-images.yml` | group `site-images-${{ github.ref }}`, `cancel-in-progress: true` | main/dispatch group per `github.sha`, `cancel-in-progress: false`; PR group per `github.ref`, `cancel-in-progress: true` |
| `site-version.yml` | group `site-version-${{ github.ref }}`, `cancel-in-progress: true` | group `site-version-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |
| `startup-memory-gate.yml` | no concurrency block | group `startup-memory-gate-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |

`release.yml` (tag trigger) keeps group `release-${{ github.ref }}` with `cancel-in-progress: false`. No job, gate, threshold, trigger, permission or required-check name changed. No product code, test, `runtime.ts`, git tool or `context-cost-check.mts` changed. No version bump (0.1.72).

The `pull_request` value in the mixed workflows is:

```yaml
cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

and the group uses `github.ref` only for a pull request, otherwise `github.sha`:

```yaml
group: <workflow>-...-${{ github.event_name == 'pull_request' && github.ref || github.sha }}
```

## Why one group per commit

GitHub Actions keeps at most one running and one pending run in a concurrency group. With `cancel-in-progress: false` on a per-ref group, a third push can still replace the pending run. One group per commit means every `main` push has its own group, so no later push can cancel its running or pending checks. Pull requests still share one group per ref and cancel older runs on the same PR.

The observed cancelled checks on `59a145bd` (`Container image`, `Composite action`, `npm tarball`, `Scores against the budget`) came from `distribution.yml` and `lighthouse.yml`, which still had `cancel-in-progress: true` on main. `ci.yml` already had `false`; its per-ref group is tightened to per-commit for main.

## Jobs and `HEAD`

No gate job depends on the checked-out commit remaining the newest commit on `main`. `actions/checkout@v7` checks out the commit that triggered the run, and the job validates that commit. Two helper workflows write to `main` (`lockfile.yml`, `site-captures.yml`) only when a file must change. If another commit lands before their `git push`, the push can be rejected as non-fast-forward. That is a push race, not a cancellation; the per-commit group keeps the run visible. No gate job needed a fix. Details are in `console/docs/ci-concurrency.md`.

## Gates

- **Workflow YAML parse:** installed `js-yaml` in `/tmp/r294-yaml` (not in the repository) and parsed every `.github/workflows/*.yml`. Result: `YAML PARSE OK: 9 files`; each file has a `name`, an `on` block and jobs. Parsed concurrency values match the table above.
- **`npm run verify:docs`** (from `agent-env-mcp-server/`): exit 0 after this proof file was added.
- **`npm run check:facts`** (from the repository root): exit 0 (`facts match: 0.1.72 with 384 tools in 52 groups, 88 test suites, 7 client profiles`).

## What could not be tested locally

A local YAML parser cannot test GitHub Actions concurrency scheduling. The next real push to `main` should show one run per matching workflow for that commit, with no cancelled checks caused by the next push. The commit that adds this policy and the next push after it are the first live check.

## Files touched

- `.github/workflows/ci.yml`
- `.github/workflows/distribution.yml`
- `.github/workflows/lighthouse.yml`
- `.github/workflows/lockfile.yml`
- `.github/workflows/site-captures.yml`
- `.github/workflows/site-images.yml`
- `.github/workflows/site-version.yml`
- `.github/workflows/startup-memory-gate.yml`
- `console/docs/ci-concurrency.md`
- `console/docs/proof/r294-ci-concurrency.md` (force-added; proof files are gitignored)
- `console/CHANGELOG.md`
