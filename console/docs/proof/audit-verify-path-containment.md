# audit_verify path containment — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `20e49746`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`audit_verify` in `console/agent-env-mcp-server/src/tools/audit.ts` built its
candidate list as:

```ts
const candidates = isAbsolute(raw)
  ? [raw]
  : [await resolveInsideReal(config.home, raw), await resolveInsideReal(config.workspaceDir, raw)]
```

An absolute `file` argument therefore skipped `resolveInsideReal` entirely and
went straight to `stat`/`readFile`. A reproduction with a canary JSON file in
`/tmp` outside both `home` and `workspaceDir` returned:

```text
{"isError":true,"text":"...\"format\":\"OUTSIDE_CANARY_FORMAT\",\"valid\":false,\"code\":\"AUDIT_BUNDLE_FORMAT_UNSUPPORTED\",\"reason\":\"The file says format \\\"OUTSIDE_CANARY_FORMAT\\\"; ...\"sizeBytes\":52 ..."}
```

The file was read and its top-level `format` plus byte size were reflected in
the response, yielding a local-file read oracle outside the path roots. The
same guard bypass would also follow symlinks because `resolveInsideReal` was
not called.

## 2. Fix

`console/agent-env-mcp-server/src/tools/audit.ts`: every candidate is now resolved through
`resolveInsideReal(root, raw)` for `root` in `[config.home,
config.workspaceDir]`; a root that throws (outside or symlinked) is skipped.
Absolute paths inside home or workspace still resolve and verify; paths
outside both roots produce no candidate and return `AUDIT_BUNDLE_NOT_FOUND`
without reading the file. The unused `isAbsolute` import was removed.

Regression in `console/tests/execution-security.test.ts`
(`testAuditVerifyPathGuard`) builds a minimal `audit_verify` registration with
temp `home`/`workspace`, writes `outside.json` with
`format: "OUTSIDE_AUDIT_CANARY"` and creates `inside.json` in the temporary `home` directory with
`format: "INSIDE_AUDIT_CANARY"`, then asserts:

- outside absolute file returns `AUDIT_BUNDLE_NOT_FOUND` and the response does
  not contain `OUTSIDE_AUDIT_CANARY`;
- absolute file inside `home` is still read (`INSIDE_AUDIT_CANARY` appears).

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx /tmp/repro-audit-outside.ts
{"isError":true,"text":"AUDIT_BUNDLE_NOT_FOUND: no bundle at \"/root/.hermes/cache/scratch/audit-outside-.../outside.json\". Nothing was read, and no verdict was given."}
$ cd console && npx tsx tests/execution-security.test.ts
PASS audit_verify path guard: absolute paths outside home/workspace are refused, inside-home bundles still verify
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
```

## 4. Limits

The tool still accepts `bundle` as inline text/object for bundles that are not
on disk. No thresholds, tool counts, profiles, suites or version changed.
