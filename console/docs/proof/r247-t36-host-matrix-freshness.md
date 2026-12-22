# R247 / T36 — host matrix freshness test and refresh checklist

Date: 2026-12-19. Version stays 0.1.72; 390 tools in 52 groups, 88 test suites,
7 client profiles, 20 hosts. No host, setup, tool, threshold, limit, ranking or
version change.

## What was done

- `console/tests/host-smoke.test.ts` (in the existing R206/R209/R227 matrix
  section, so the suite count stays 88) now also checks freshness:
  - `HOST_MATRIX_CHECKED` is a real `YYYY-MM-DD` calendar date (`Date` round
    trip) and is not in the future (UTC date comparison);
  - `HOST_MATRIX` and `SETUP_HOSTS` still have exactly **20** hosts;
  - an `unknown` support cell or `defaultProtocolEra: 'unknown'` is allowed
    only when `protocolNote` has the word `unknown` and an explicit reason
    (`no source`, `no ... source`, `not stated` or `not documented`). The
    matrix stores no per-row `checked` field or separate `unknown` reason
    field; one global `HOST_MATRIX_CHECKED` applies to every row. Allowed
    entry example: `"Protocol era is unknown: no source states 2025-11-25
    versus 2026-07-28 / server/discover."` Today the only unknown cell is
    `microsoft-365-copilot.defaultProtocolEra = 'unknown'` and it has exactly
    that reason in `protocolNote`;
  - every row whose checked date is older than **45 days** prints
    `WARN host-matrix refresh due: <name> (<host>) checked <date> is <N> days
    old (limit 45); refresh according to docs/host-matrix.md`. This is a
    warning by default so a calendar date alone does not break unrelated CI;
    `HOST_MATRIX_FRESHNESS_STRICT=1` turns the same row into a test failure.
    The current date is 2026-12-18, one day before the test date, so no
    warning was printed now.
  - The existing byte-for-byte check between
    `agent-env-mcp-server/src/lib/host-matrix.ts` and
    `console/agent-env-mcp-server/src/lib/host-matrix.ts` still runs; neither
    file was changed.
- `console/docs/host-matrix.md`: new section "Refresh checklist (rows older
  than 45 days)" with the 45-day rule, what the test checks, the allowed
  `unknown` entry and the four steps: official changelog, MCP extension
  client matrix and host client/extension docs, one smoke for a new host or
  changed surface, update `HOST_MATRIX_CHECKED` plus the "Checked on" date and
  run the host smoke.
- `console/docs/hosts/README.md`: short "Refresh checklist (older than 45
  days)" section with the same four steps and a link to the full checklist.
- `console/CHANGELOG.md`: entry under `## 0.1.72 - 2026-12-16`.

## Local results

From `console/`:

- `npx tsx tests/host-smoke.test.ts` → exit 0,
  `PASS R103 host smoke: real SDK client over Streamable HTTP, R96 surfaces,
  sources and webhooks, 4649 ms` (includes the new matrix freshness checks;
  no warning because the checked date is 1 day old).
- `npm test` → exit 0 (all console suites passed; suite count stays 88).
- `npm run lint` (`tsc --noEmit`) → exit 0.
- `cd ../agent-env-mcp-server && npm run verify:docs` → exit 0,
  `Every link resolves, every anchor exists, every number matches the
  registry, ...`.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → exit 0,
  `facts match: 0.1.72 with 390 tools in 52 groups, 88 test suites, 7 client
  profiles (local checkout)`.

## CI after push

Commit `9836290e` on `main` (rebased onto `a506d57c`; the CHANGELOG
conflict kept both R239, R244 and the R247 entry). About 90 seconds after the
push the commit had 6 check runs: 4 success, 2 in progress
(`Container image`, `Scores against the budget`); no failures were reported at
that read. `check-facts` and `verify:docs` were rerun after the rebase and
exited 0. A later commit that only updates this proof starts a new CI run.
