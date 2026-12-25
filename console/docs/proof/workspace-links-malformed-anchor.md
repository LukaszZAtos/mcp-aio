# Malformed Markdown anchor crash — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `b89c1774` / current main.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`validateWorkspaceLinks` in
`console/agent-env-mcp-server/src/lib/workspace-links.ts` decoded every link
fragment with `decodeURIComponent(anchorRaw)` outside any try/catch:

```text
Broken: [BadEncoding](#%E0%A4%A)
```

`decodeURIComponent('%E0%A4%A')` throws `URIError: URI malformed`, so
`GET /api/code/links` rejected instead of returning the normal broken-link
report for a repository containing that Markdown.

## 2. Fix

- `workspace-links.ts`: added `safeDecodeAnchor` that returns the raw fragment
  when `decodeURIComponent` throws; the anchor is then checked normally and an
  unmatched one is reported as `missing_anchor`.
- `console/tests/links-and-import-graph.test.ts`: the README fixture now includes
  the link shown in section 1, whose fragment is the malformed percent-encoding
  `#%E0%A4%A`; asserts broken count 4 and a `missing_anchor` finding for that
  target. The example is written here without link brackets in inline code so
  `npm run verify:docs` does not read it as a real anchor and fail on it.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/links-and-import-graph.test.ts
PASS links-and-import-graph tests (broken file/anchor/escape, malformed anchor encoding, fenced ignore, hubs, orphans, cycles)
(exit 0)
```

## 4. Limits

Only the link-anchor decode was changed; percent-encoded file paths keep their
existing behavior. Malformed anchors are reported, not silently accepted. No
thresholds, tool counts, profiles, suites or version changed.
