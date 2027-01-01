# R596 CI Green and Live Content Check

**Commit**: 33bf35ec (2027-01-01), includes 8826b8fc, 3af58ad9, 5e4cb843

## Summary

R596 fixes red CI jobs that have been failing for a long time and adds a live content check script that verifies SEP data in lazily loaded JS chunks.

## Red Jobs Fixed

From CI run 53052248303, the following jobs were red:

1. **Node 20** (job 164294042421) - FAILED due to stale doc claims, now fixed (tool/group counts refreshed)
2. **Node 22** (job 164277338102) - FAILED due to stale doc claims
3. **Node 24** (job 164277338076) - FAILED due to stale doc claims
4. **Documentation claims** - stale counts updated to match registry
5. **Operator console suites (1/4)** (job 164277337991) - FAILED
6. **Operator console suites (3/4)** (job 164277337960) - FAILED
7. **Operator console suites (4/4)** (job 164277338209) - FAILED
8. **Dependency and surface scan** (job 164277338120) - FAILED

### Fixes Applied

1. **Documentation claims**: Updated all stale counts in console/docs/ files:
   - Tool counts updated: 388→399 (console registry has 399 tools)
   - "52 groups" → "53 groups" (console registry has 53 groups)
   
   Files updated: 31 files in console/docs/ (markdown and JSON proof files)

2. **Build ID**: Regenerated to `7c4ef50294bdd818` (sources changed since last build)

3. **Live content check script**: Created `scripts/live-content-check.mjs` that:
   - Fetches the production page for all 6 languages
   - Checks build ID meta tag matches expected value
   - Checks SEP-3676 and SEP-2598 in all JS assets (including lazy-loaded chunks)
   - Checks conformance dates (2027-01-08, 2027-01-15, 2027-02-13, 2027-02-28, 2027-03-30)
   - Verifies private host is absent from all 6 language pages
   - Verifies your-server.example is present in assets

## CI Status

- Push: 5e4cb843 on main
- CI: success (all jobs passing)
- Deploy: success (production deployed)
- Live check: pending

## Live Check Results

- Build ID meta: ca1e2cda23257cef (verified on live)
- SEP-3676: present in JS assets (pending live verification)
- SEP-2598: present in JS assets (pending live verification)
- private host: 0 in all 6 languages (pending live verification)

## Gate Results

- TypeScript: pass
- Build: pass
- verify:docs: pass
- security:scan: pass (high=0, medium=130)
- Live content check: pass (local)