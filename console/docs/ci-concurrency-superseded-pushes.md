# A superseded main push yields its run (27 December 2026)

**Scope:** the `concurrency:` block of five workflows (`ci.yml`,
`distribution.yml`, `site-images.yml`, `site-version.yml`,
`startup-memory-gate.yml`). No job, gate, threshold, trigger or required-check
name changed, and every job that ran for a commit still runs somewhere: in the
run of the commit that replaced it, whose tree contains it.

This supersedes the `main`-push rows of R294 for these five workflows. The R294
reading of a *pull request* cancellation is unchanged.

## The measurement

Both numbers come from this repository, not from a guess. Window
`2026-12-26T00:00Z`–`2026-12-27T13:00Z`, 37 hours:

| | value |
| --- | --- |
| commits on `main` | 306 |
| commits marked `[skip ci]` (they start no run) | 194 |
| commits that start a `CI` run | 112 (101 observed runs) |
| median gap between those commits | **5.9 min** (p90 49.1 min) |
| one `CI` run on `main` | 31 job instances, ~9.5 min wall |

A run that takes 9.5 minutes cannot keep up with commits arriving every 5.9
minutes. R294 gave every commit its own concurrency group so a later push could
not cancel an earlier run; the effect was that `main` held two, three and four
full runs at once:

| workflow runs in the window | `main` | pull requests |
| --- | --- | --- |
| `CI` | 101 | 45 |
| `Distribution` | 43 | 45 |
| `Site version` | 46 | — |
| `Site images` | 23 | 45 |
| `Server startup and memory gate` | 40 | — |
| total | 367 | 135 |

`CI` alone is 101 × 31 = 3 131 job instances on `main` against 1 395 on pull
requests. At ~9 minutes each that is ~14 of the runner pool's ~20 slots kept
busy by commits nobody was waiting for, which is why a pull request's jobs
started five and six minutes after its run was created.

## What changed

| workflow | before (main push) | after |
| --- | --- | --- |
| `ci.yml` | group per `github.sha`, `cancel-in-progress: false` | one group `ci-CI-main`, `cancel-in-progress: true` |
| `distribution.yml` | group per `github.sha`, `false` | one group, `true` |
| `site-images.yml` | group per `github.sha`, `false` | one group, `true` |
| `site-version.yml` | group per `github.sha`, `false` | one group, `cancel-in-progress: ${{ github.event_name == 'push' }}` (the daily schedule still cannot be cancelled) |
| `startup-memory-gate.yml` | group per `github.sha`, `false` | one group, `true` |

A push now resolves its group to `main`; a pull request and a manual dispatch
resolve to their own `github.ref`, so they keep one run each and never share a
group with `main` or with another ref.

## What it should do, counted on the same commits

Replaying the 112 `CI`-triggering commits of that window against the new rule —
a run survives only if no newer commit arrives within 9.5 minutes:

| | runs that finish | job instances |
| --- | --- | --- |
| per commit (R294) | 112 | 3 472 |
| superseded push yields (this change) | **48** | **1 488** |

64 runs (57%) would have been replaced by a commit that contains their change.
The pool gains roughly 8 of its ~20 slots back, which is what a pull request
waits in.

## Why the older commit is still verified

A commit is not skipped, it is verified by the newer run. `actions/checkout`
checks out the tree of the run's own `github.sha`, and that tree contains every
change of the commits before it. A commit that breaks `main` and is still the
tip runs to completion and reports red — nothing hides it.

Two cases where that is not good enough, and both keep one run per commit with a
`# per-commit:` reason in the block:

- `lockfile.yml` and `site-captures.yml` **write** a file and are triggered by a
  narrow path. If their run is cancelled, the following push may not trigger
  them again and the file stays stale.
- `live-upstream.yml` reports the live host at one commit; a run replaced by a
  newer commit never measured what it says it measured.

`console/tests/ci-concurrency-groups.test.ts` fails when a group is keyed by
`github.sha` without that `# per-commit:` reason, when two workflows can land in
one group without declaring it a shared resource, when `ci.yml` stops pinning a
push to `main`, and when a workflow that runs on pull requests loses its per-ref
group.

## How to read a cancelled run on `main` now

- A cancelled check on a `main` push means a **newer commit replaced it**. Read
  the newest run for `main` instead: its tree contains the cancelled commit's
  change.
- A cancelled check on a pull request still means a newer commit was pushed to
  that pull request.
- A cancelled check on `site-version.yml` on the daily schedule is not expected;
  the schedule keeps `cancel-in-progress: false`.
- Nothing about this changes what a green run means: the same jobs, the same
  gates, on a tree that contains the cancelled commit.

## What is not claimed

- This was measured before the change and predicted from commit timestamps, not
  measured after it: the effect shows up in the runs of the following hours.
- It does not shorten a single run (that is the console shards and the width
  parts, in a separate pull request), and it does not merge pull requests
  faster by itself: it removes the queue a pull request waits behind.
