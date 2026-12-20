# R396 / T127 — machine-checked conformance audit summary

**Date:** 2026-12-20
**Task:** T127 (round 35 research, planned as R374; shipped as R396)
**Scope:** summary JSON and exit-check path for the pinned `@modelcontextprotocol/conformance@0.2.0`
baseline plus a deterministic parser test in an existing suite. No baseline
entry, threshold, workflow job, version or product surface changed.

## What changed

- `console/scripts/mcp-conformance-audit.mts`:
  - `buildConformanceSummary()` parses saved `server-2026-07-28`,
    `server-2025-11-25` and `auth-metadata-*` `checks.json` files, applies the
    pinned expected-failures baseline and returns a stable JSON summary with
    `suiteVersion: "0.2.0"`, per-revision pass/failure/skip/warning/info
    counts, auth metadata counts and baseline entries/matched/unexpected/stale.
  - `--summary-out PATH` writes that summary in a full audit run and sets exit
    1 when it is not OK.
  - `--summary-only` reads existing artifacts from `--output-dir` without
    starting the console, proxy or network suite, writes the optional summary
    and exits 0 only when both revisions are present, auth metadata has no
    failure and the baseline has no unexpected or stale entries.
  - The script only runs `main()` when invoked as the entrypoint, so the parser
    can be imported by tests without side effects.
- `console/tests/transport-conformance.test.ts`: deterministic fixture test in
  the existing suite. It accepts the current summary (192 passed / 1 expected
  failure on 2026-07-28, 82 passed / 0 failures on 2025-11-25, auth metadata
  2/2 on both revisions, baseline 1 matched) with exit 0, and rejects a
  synthetic unexpected failure with exit 1. No live network is used.
- `console/docs/mcp-conformance.md`: refreshed the baseline count to the R291
  one-entry state and added one copyable `--summary-only` command.
- No conformance baseline entry changed; no workflow job was added. D15 stays
  open and the live network suite remains manual.

## Result

- No new suite file, so the total stays 88.
- The proof is in `console/docs/proof/r396-round35-next.md`.
