# Proof: a superseded main push yields its run (27 December 2026)

Branch `fix/vibe/ci-superseded-main-runs`. Repository `LukaszZAtos/mcp-aio`.
Every number below was produced by the commands quoted next to it, on this
checkout, before the change was pushed.

## 1. How many runs `main` was paying for

```
gh api "repos/LukaszZAtos/mcp-aio/actions/runs?created=%3E%3D2026-12-26T00:00:00Z&per_page=100" --paginate \
  -q '.workflow_runs[] | "\(.name)\t\(.event)\t\(.head_branch)"'
```

37 hours, 503 runs:

| | `main` pushes | pull requests | manual |
| --- | --- | --- | --- |
| `CI` | 101 | 45 | 1 |
| `Distribution` | 43 | 45 | — |
| `Site version` | 46 | — | — |
| `Lighthouse` | 43 | — | — |
| `Server startup and memory gate` | 40 | — | — |
| `Site images` | 23 | 45 | — |
| one-off helper workflows (`fix-r5xx-push`, `r5xx-hero`, …) | 71 | — | — |
| total | 367 | 135 | 1 |

`CI` on `main` is 101 runs × 31 job instances = 3 131 instances; on pull requests
45 × 31 = 1 395. A `CI` run on `main` took 526–750 s in the two runs measured for
the console-shard work. At ~9.5 minutes and ~20 available slots, `main`'s
superseded commits held ~14 slots.

## 2. Why one group per commit could not keep up

```
git log --format='%ct %s' origin/main --since=2026-12-26T00:00:00Z
```

306 commits on `main` in 37 hours: 194 marked `[skip ci]` (they start no run) and
112 that start one. Median gap between two of those commits: **5.9 minutes**
(p90 49.1). A run takes 9.5. Replaying the 112 against "a run survives only if no
newer commit arrives within 9.5 minutes":

| | runs that finish | job instances |
| --- | --- | --- |
| one group per commit (R294) | 112 | 3 472 |
| superseded push yields (this change) | 48 | 1 488 |

57% of the runs were for commits that a later commit already contained.

## 3. What changed

Five workflow `concurrency:` blocks. `group` resolves a push to `main` (instead
of `github.sha`) and `cancel-in-progress` is `true` (instead of `false`);
`site-version.yml` cancels on `push` only, so its daily schedule is untouched.
Pull requests and manual dispatches keep one group per `github.ref`.

| workflow | group after | cancel after |
| --- | --- | --- |
| `ci.yml` | `ci-CI-main` on push | `true` |
| `distribution.yml` | `distribution-Distribution-main` | `true` |
| `site-images.yml` | `site-images-Site images-main` | `true` |
| `site-version.yml` | `site-version-Site version-main` | `${{ github.event_name == 'push' }}` |
| `startup-memory-gate.yml` | `startup-memory-gate-Server startup and memory gate-main` | `true` |

Three workflows keep one run per commit, with the reason written in the block:

| workflow | why it may not be replaced |
| --- | --- |
| `lockfile.yml` | it writes `package-lock.json`; a cancelled run leaves it stale for a commit whose trigger (`package.json`) no later push repeats |
| `site-captures.yml` | it commits screenshots; a cancelled run leaves them stale on the same trigger |
| `live-upstream.yml` | it reports the live host at one commit; a run replaced by another never measured what it reports |

## 4. What runs to prove it

```
cd console
npx tsx tests/ci-concurrency-groups.test.ts     # 5 assertions, 5 pass
npx tsx tests/test-plan.test.ts                 # unchanged on this branch
npm run verify:generated                        # 22/22 artifacts fresh
npm run security:scan                           # high=0
cd .. && npm run verify:docs                    # documentation links, anchors, counts
bash tools/eslint.sh                            # eslint over the workflow-facing TS
```

`tests/ci-concurrency-groups.test.ts` is in `npm test`'s chain, so `CI` runs it on
the commit being checked:

1. every `concurrency:` block names a `group:` and a `cancel-in-progress:`;
2. no group omits `github.workflow` unless the block declares
   `# shared resource: …` (`lighthouse.yml`, `release.yml`);
3. no group keys on `github.sha` unless the block declares `# per-commit: …`
   (`lockfile.yml`, `site-captures.yml`, `live-upstream.yml`);
4. `ci.yml` pins a push to `main` and cancels a superseded run;
5. a workflow that runs on `pull_request` keeps a per-`ref` group.

## 5. What is not proven

- The saving is predicted from commit timestamps, not observed: the effect is
  visible in the runs of the hours after this lands, and the numbers to check are
  "`CI` runs on `main` per hour" and "minutes between a pull request's run being
  created and its first job starting".
- Nothing here makes a single run shorter. The console shards and the width parts
  are a separate pull request.
- Nothing here merges pull requests faster by itself. It removes the queue they
  wait behind; a red `main` (9 of 18 completed runs in the same window) still
  holds every merge and is a different job.
