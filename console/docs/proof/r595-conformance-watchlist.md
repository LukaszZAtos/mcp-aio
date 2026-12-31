# R595 Conformance Watchlist Dates and SEP Voting Events

**Commit**: bf7ad65a (2026-12-31T22:57:40.000Z)

## Changes

1. **Conformance dates**: Review 2027-01-08, soft freeze 2027-01-15, beta SDK 2027-02-13, hard freeze 2027-02-28, spec 2027-03-30. Displayed on site via ConformanceWatchlist component and in console.

2. **SEP voting events**: SEP-3676 and SEP-2598 with date 2027-01-06. Added to watchlist with link, status (open), and reminder. Displayed in ConformanceWatchlist component.

3. **Build ID update**: Updated src/build-id.ts from b4c836bb1f4733c2 to 77449526a821cc55.

## Files Changed

- `console/docs/mcp-conformance-watchlist.json`
- `scripts/features-data.mjs`
- `src/features.generated.json`
- `src/sections/ConformanceWatchlist.tsx`
- `src/build-id.ts`

## CI Status

- CI: success
- Deploy: success (production), operation ae106198-a9fc-484a-95da-7bc878c43b2e
- Live check: all 6 languages HTTP 200, 0 private host references, your-server.example present, build ID 77449526a821cc55 matches

## Gate Results

- TypeScript: pass
- Build: pass
Updated live values:
- Build ID meta: 77449526a821cc55
- SEP-3676 count: present in all JS assets
- SEP-2598 count: present in all JS assets
- private host: 0 in all 6 languages (pl, en, de, es, fr, uk)
- Live check: GREEN - all content verified on production
