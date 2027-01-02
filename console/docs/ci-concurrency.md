# CI concurrency policy (R294)

**Date:** 2026-12-19
**Scope:** workflow concurrency for pushes to `main` and pull requests. No job, gate, threshold, trigger, required-check name or product file changed.

> **Superseded on `main` pushes (27 December 2026).** The per-commit groups below
> spent about 70% of the runner pool on `main` commits nobody was waiting for,
> because `main` took a commit every 5.9 minutes while a run takes 9.5. A push
> now resolves its group to `main` and replaces the run of the commit it
> superseded, on `ci.yml`, `distribution.yml`, `site-images.yml`,
> `site-version.yml` and `startup-memory-gate.yml`. The pull-request rows below
> stand unchanged. Numbers, the two documented exceptions and how to read a
> cancelled check on `main`: [ci-concurrency-superseded-pushes.md](ci-concurrency-superseded-pushes.md).

## Live Lighthouse queue (2026-12-24)

The Lighthouse workflow now uses one group, `lighthouse-freebuff-live`, with
`queue: max` and `cancel-in-progress: false`. This supersedes its R294 row below.
All pushes and manual audits measure the same live site, even when the commits
differ. GitHub allows up to [100 pending runs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
in this group. Further arrivals can be cancelled at capacity.

Before collecting scores, the job checks the first configured page. HTTP 429
allows up to four waits of at least 30, 60, 120 and 120 seconds through the
shared helper `scripts/lib/http-retry.mjs`. Retry-After can extend a wait
within a six-minute total sleep budget. Longer delays and other non-200
responses fail the check. A 429 during collection still fails the audit. All
seven URLs, three runs and median score requirements remain.
Run `node --test .github/scripts/lighthouse-ready.test.mjs` to test without
network access.

R612 also routes the live requests of `scripts/check-site-build.mjs`
(`Site version`) and `scripts/live-content-check.mjs` through the same helper:
only HTTP 429 is retried, with base 2 s backoff doubled to a 30 s cap and a
240 s total budget, `Retry-After` honored up to 120 s, at most two requests in
flight, and six attempts. A lasting 429 still fails the step with a readable
line.

## Problem

Several chats push to `main` in the same hours. GitHub Actions keeps one running run and one pending run per concurrency group. A newer push in the same group cancels the running run when `cancel-in-progress: true`, and can replace a pending run even when it is `false`. On 19 December 2026 this left main commits with cancelled checks: `5060fcb8` had 3 cancelled checks, `59a145bd` had 4 cancelled checks (`Container image`, `Composite action`, `npm tarball`, `Scores against the budget`) and `8d8fa03d` lost a run. The cancelled checks were not failures.

## Workflows before and after

All workflows are under `.github/workflows/`. The table lists every workflow, its triggers, and the concurrency setting before and after R294.

| Workflow | Triggers | Before | After |
| --- | --- | --- | --- |
| `ci.yml` (CI) | `push` main with path filter; `pull_request` main with path filter; `workflow_dispatch` | group `ci-${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: false` | main push/dispatch: group `ci-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false`; PR: group per `github.ref`, `cancel-in-progress: true` |
| `distribution.yml` (Distribution) | `push` main; `pull_request`; `workflow_dispatch` | group `distribution-${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: true` | main push/dispatch: group per `github.sha`, `cancel-in-progress: false`; PR: group per `github.ref`, `cancel-in-progress: true` |
| `lighthouse.yml` (Lighthouse) | `push` main; `workflow_dispatch` | group `lighthouse-${{ github.ref }}`, `cancel-in-progress: true` | group `lighthouse-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |
| `lockfile.yml` (Lockfile) | `push` main on `package.json` or this workflow; `workflow_dispatch` | group `lockfile`, `cancel-in-progress: true` | group `lockfile-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |
| `release.yml` (Release) | `push` tags `v*` | group `release-${{ github.ref }}`, `cancel-in-progress: false` | unchanged (tags are unique; a publish is never cancelled) |
| `site-captures.yml` (Site captures) | `push` main on this workflow; `workflow_dispatch` | group `site-captures`, `cancel-in-progress: true` | group `site-captures-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |
| `site-images.yml` (Site images) | `push` main with path filter; `pull_request` main; `workflow_dispatch` | group `site-images-${{ github.ref }}`, `cancel-in-progress: true` | main push/dispatch: group per `github.sha`, `cancel-in-progress: false`; PR: group per `github.ref`, `cancel-in-progress: true` |
| `site-version.yml` (Site version) | `push` main; daily `schedule`; `workflow_dispatch` | group `site-version-${{ github.ref }}`, `cancel-in-progress: true` | group `site-version-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |
| `startup-memory-gate.yml` (Server startup and memory gate) | `push` main with path filter; `workflow_dispatch` | no concurrency block | group `startup-memory-gate-${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false` |

The `pull_request` value is `${{ github.event_name == 'pull_request' }}`. The group uses `github.ref` only for a pull request and `github.sha` otherwise, so every main commit gets its own group.

## What a push to main now guarantees

- Each workflow run for a `main` push has its own concurrency group keyed by workflow name and commit SHA.
- A later push to `main` cannot cancel the running or queued checks of an earlier commit. All jobs in that commit's run can finish and report a result.
- Expensive once-per-commit jobs (`Container image`, `Packed tarball`, `Composite action`, `Console container image`, `Console widths`) stay in place. No job, gate, trigger, threshold or required-check name was removed or renamed.
- Path filters still decide which workflows start. A push that does not match a workflow's paths does not start that workflow, as before.
- Pull requests keep one group per pull request ref with `cancel-in-progress: true`. A new commit on the same PR cancels the older PR run, so the PR shows the result of its latest commit.

## How to read a cancelled run

- Before R294, a cancelled check on a `main` push meant a newer push took over the same concurrency group. It was not a test failure.
- After R294, a cancelled check on a `main` push is not expected from a newer push. If one appears, check whether it is a run from before this change, a manual cancellation, or a workflow file that still uses a shared group. Do not read it as a failing test.
- A cancelled check on a pull request means a newer commit was pushed to the same pull request. It is expected and not a failure.
- A run cancelled by GitHub because of an outage or manual `Cancel workflow` is an infrastructure event, not a gate result.

## Jobs and the checked-out commit

No gate job depends on the checked-out commit remaining the newest commit on `main`. `actions/checkout@v7` checks out the commit that triggered the run, and the job validates that commit. A queued run for an older commit is therefore still a valid check for that commit.

One helper workflow writes to `main`:

- `lockfile.yml` commits `bun.lock` only when it differs from what `bun install --lockfile-only` writes.

`site-captures.yml` no longer commits; R296 retired its dead external source and it now validates/generates from committed repository screenshots and builds the site with read-only permissions. See `console/docs/site-captures.md`.

`lockfile.yml` checks out its event commit and pushes only when there is a change. If another chat pushes a commit before its `git push`, the push can be rejected as non-fast-forward. That is a push race, not a cancellation, and the per-commit group now keeps the failed run visible instead of hiding it. No gate job relies on `HEAD`; if the helper hits that race, the next matching push or `workflow_dispatch` regenerates the change on the new `main`. No workflow step needed a change for this beyond the concurrency policy.

## What is not proven locally

A workflow YAML parser proves the files are valid YAML. It cannot prove how GitHub Actions assigns concurrency groups on a live push. The next real push to `main` should show one run per workflow per commit, with no cancelled checks from the next commit. The commit that introduced this change, and the next push after it, are the first live check.

Proof and gate results: `console/docs/proof/r294-ci-concurrency.md`.
