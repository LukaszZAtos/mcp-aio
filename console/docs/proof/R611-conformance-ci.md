# R611: Testability - informational conformance CI job and regression guards

**Status:** draft committed with the functional change; CI run URL, counts and exit codes are recorded after the run in a follow-up docs commit.

- Conformance CI job: pinned `@modelcontextprotocol/conformance@0.2.0`, cached CLI, one-entry expected-failures baseline, saved summary.
- i18n guard: `i18n-build --check` fails on duplicate and missing keys; `console/tests/r611-testability.test.ts` covers 7 fixtures.
- CHANGELOG proof guard: every proof path named in `console/CHANGELOG.md` exists.
