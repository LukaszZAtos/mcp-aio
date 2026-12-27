# Console widths: an orphaned wait no longer hides the real failure (proof)

Date: 2026-12-25. Started from `main` at `ba7fd7b1`, worktree clean apart from
this change. One test file changed: `console/tests/view-recovery-browser.mjs`.
No assertion was removed and no expectation was relaxed.

## Failure as it appeared in CI

`Console widths` (job `160088685820`, run `51783661099`, PR #21) died after
`PASS Dojo survives incomplete analysis and apply responses` with:

```
node:internal/process/promises:394
    triggerUncaughtException(err, true /* fromPromise */);
page.waitForResponse: Target page, context or browser has been closed
=========================== logs ===========================
waiting for response "https://console.test/api/dojo/compare?runAId=run_…"
    at console/tests/view-recovery-browser.mjs:214:26
```

That message names the *browser*, not the defect: a `page.waitForResponse`
created next to another step stayed pending after that step threw, the test
body unwound, `browser.close()` rejected the leftover wait, and Node reported
that rejection as an uncaught exception — the real cause was never printed.

## Reproduction before the change

Two throwaway copies of the test (deleted afterwards) each failed on purpose
one line after an orphaned wait was created, so the only question was which
error the process reports. The copy built from `HEAD` reproduced the CI output
byte for byte:

```
$ node tests/zz-orphan-old.mjs
PASS Dojo survives incomplete analysis and apply responses
node:internal/process/promises:394
page.waitForResponse: Target page, context or browser has been closed
    at …/console/tests/zz-orphan-old.mjs:229:10
```

## What changed

`console/tests/view-recovery-browser.mjs` gained two small helpers next to the
`errors` array:

- `tracked(wait)` returns the same wait but also registers a rejection-proof
  mirror in a `Set`, so a wait nobody awaits can never become an uncaught
  exception;
- `settleWaits()` awaits `Promise.allSettled` of that `Set` and clears it.

Every wait that is raced against another step now goes through `tracked`, and
each block settles its leftovers in a `finally` before the browser closes:

- the out-of-order Dojo comparison block (`finally { delayed.resolve(); await
  settleWaits() }`), which also gained
  `assert.ok(delivered, 'the delayed first comparison response was never awaited')`
  instead of calling `.finished()` on `undefined` and turning a first failure
  into a `TypeError`;
- the language fallback loop (`try { … } finally { await settleWaits() }`).

## Evidence after the change

Same forced-failure copy, now built from the patched file:

```
$ node tests/zz-orphan-new.mjs
AssertionError [ERR_ASSERTION]: forced failure inside the comparison block
    at …/console/tests/zz-orphan-new.mjs:247:12
```

The real cause is reported, the orphaned wait stays contained, and the process
still exits 1.

The unmodified test is green in this worktree against the built client bundle
(`npm run build:client`, Chromium `chromium-1234`, `CHROMIUM_PATH` set):

```
PASS collaboration 502, navigation and explicit reload
PASS disk capacity, old console responses and 403 vs 502
PASS explicit training verification with matching suite and pinned version
PASS Guardian separates active incidents, sequence length and last error
PASS Dojo survives incomplete analysis and apply responses
PASS Dojo retains the latest pair when comparison responses arrive out of order
PASS overview and inference providers after two consecutive 502 responses each
PASS provider outage shows retry instead of an empty list
PASS API language follows fallback and recovery after catalog 502
```

## Risk note

Test-only change: the production code path is untouched, so a green run cannot
be bought by weakening what the test asserts — the nine checks above and their
assertions are unchanged. The remaining risk is the opposite one and is now
visible: if the recovered views really do misbehave, the run fails with the
assertion that noticed instead of a browser-closed stack trace, which is what
the `Name the first width failure (no masking)` step wants anyway.
